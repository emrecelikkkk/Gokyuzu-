    // Service Worker: sw.js dosyası aynı kökenden yüklenir (blob: URL'si tarayıcılarda reddedilir).
    (function registerServiceWorker() {
      const secure = location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1";
      if ("serviceWorker" in navigator && secure) {
        // Yeni sürüm kendiliğinden gelir: saatte bir ve uygulamaya dönünce denetlenir; ekran o an
        // kullanılıyorsa yenileme, uygulama arka plana geçene kadar bekler
        const ilkKurulum = !navigator.serviceWorker.controller;
        let yeniSurum = false, yenilendi = false, sonDenetim = Date.now();
        const yenile = () => { if (yeniSurum && !yenilendi && document.hidden) { yenilendi = true; location.reload(); } };
        navigator.serviceWorker.addEventListener("controllerchange", () => { if (!ilkKurulum || yeniSurum) { yeniSurum = true; yenile(); } });
        navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then(reg => {
          const denetle = dk => { if (Date.now() - sonDenetim >= dk * 60000) { sonDenetim = Date.now(); reg.update().catch(() => {}); } };
          setInterval(() => denetle(60), 5 * 60000);
          document.addEventListener("visibilitychange", () => { if (document.hidden) yenile(); else denetle(5); });
        }).catch(() => {});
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
      gpsAltitude: null,
      gpsAltitudeAcc: null,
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
      55: "Yoğun Çisenti", 56: "Donan Hafif Çisenti", 57: "Donan Yoğun Çisenti",
      68: "Karla Karışık Yağmur",
      61: "Hafif Yağmur", 63: "Orta Yağmur", 65: "Kuvvetli Yağmur",
      66: "Donan Hafif Yağmur", 67: "Donan Kuvvetli Yağmur",
      71: "Hafif Kar", 73: "Orta Kar", 75: "Yoğun Kar", 77: "Kar Taneleri",
      80: "Hafif Sağanak", 81: "Orta Sağanak", 82: "Şiddetli Sağanak",
      85: "Kar Sağanağı", 86: "Yoğun Kar Sağanağı",
      95: "Gök Gürültülü Fırtına", 96: "Dolulu Fırtına", 99: "Şiddetli Dolulu Fırtına"
    };
    const getWmoText = c => WMO_TR[c] || "Değişken";
    const isRain = c => (c >= 51 && c <= 68) || (c >= 80 && c <= 82) || c >= 95;
    const isSnow = c => (c >= 71 && c <= 77) || c === 85 || c === 86;
    const getWmoEmoji = c => isSnow(c) ? "❄️" : c >= 95 ? "⛈️" : (c === 45 || c === 48) ? "🌫️" : isRain(c) ? "🌧️" : (c === 0 || c === 1) ? "☀️" : c === 2 ? "⛅" : "☁️";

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
      showToast(title, body, tagPrefix === "test" ? "✓ Test bildirimi gönderildi" : "✓ Yağış uyarısı güncellendi");
    }

    document.getElementById("testNotifBtn").addEventListener("click", async () => {
      if ("Notification" in window && Notification.permission === "default") {
        try { await Notification.requestPermission(); } catch (_) {}
      }
      await sendWeatherNotification("test");
    });

    // Yağış durumu uyarısı: 30 dakikada bir kontrol; yalnızca yağış durumu değişince bildirim
    let notifIntervalId = null;
    const CHECK_MS = 30 * 60 * 1000;

    function notifyRainChange() {
      const prevFlag = localStorage.getItem("hava_rain_soon");
      const ev = rainChangeEvent(prevFlag, state.rainSoon);
      localStorage.setItem("hava_rain_soon", state.rainSoon ? "1" : "0");
      if (!ev) return;
      const title = ev === "start" ? "🌧️ Yağış bekleniyor" : "🌤️ Yağış beklenmiyor";
      const body = `${state.name}: ${state.rainSoonText || ""}`;
      if ("Notification" in window && Notification.permission === "granted") {
        try {
          navigator.serviceWorker.getRegistration().then(reg => {
            if (reg && reg.showNotification) reg.showNotification(title, { body, tag: `rain-${Date.now()}` });
            else new Notification(title, { body });
          }).catch(() => {});
        } catch (_) {}
      }
      showToast(title, body, "✓ Yağış durumu değişti");
    }

    function start2HourScheduler() {
      if (notifIntervalId) clearInterval(notifIntervalId);
      if (!localStorage.getItem("hava_notif_last_sent")) {
        localStorage.setItem("hava_notif_last_sent", String(Date.now()));
      }
      notifIntervalId = setInterval(async () => {
        if (localStorage.getItem("hava_notif_2h_enabled") !== "1") return;
        const lastSent = Number(localStorage.getItem("hava_notif_last_sent") || 0);
        if (Date.now() - lastSent >= CHECK_MS) {
          localStorage.setItem("hava_notif_last_sent", String(Date.now()));
          await loadAllWeatherData(false);
          if (state.lastLoadOk) notifyRainChange();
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
        btn.textContent = "🔔 Yağış Uyarısı";
        showToast("🔕 Yağış Uyarısı Kapatıldı", "Otomatik yağış uyarıları durduruldu.", "Durum: Kapalı");
      } else {
        if ("Notification" in window && Notification.permission === "default") {
          try { await Notification.requestPermission(); } catch (_) {}
        }
        localStorage.setItem("hava_notif_2h_enabled", "1");
        localStorage.setItem("hava_notif_last_sent", String(Date.now()));
        if (state.rainSoon != null) localStorage.setItem("hava_rain_soon", state.rainSoon ? "1" : "0");
        start2HourScheduler();
        btn.classList.add("btn-notif-active");
        btn.textContent = "🔔 Yağış Uyarısı: Açık";
        showToast("🔔 Yağış Uyarısı Açık", "Uygulama açıkken 30 dakikada bir kontrol edilir; yalnızca yağış durumu değişince bildirim gelir. Sekme kapalıyken bildirim gelmez.", "Durum: Aktif (30 dk'da bir kontrol)");
      }
    });

    if (localStorage.getItem("hava_notif_2h_enabled") === "1") {
      document.getElementById("notifToggleBtn").classList.add("btn-notif-active");
      document.getElementById("notifToggleBtn").textContent = "🔔 Yağış Uyarısı: Açık";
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

    const fmtTarih = iso => new Date(iso).toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" });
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
          state.gpsAltitudeAcc = coords.altitudeAccuracy ?? null;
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
          "Her taraf bembeyaz olmuş dadaş; atkıyı bereyi takmadan kapıdan adımını atma!",
          "Kış kendini göstermiş dadaş; zemin kaygan, yolda yürürken adımına sahip çık!",
          "Lapa lapa kar yağıyor dadaş; sıkı giyinmeden sakın dışarı çıkma!"
        ],
        cold: [
          "Dadaş, dışarısı jilet gibi kesiyor; kat kat giyin, akşam gizli buzlanmaya göz kulak ol!",
          "Hele bu ayazda incecik çıkılır mı dadaş; kalın montu çek, kulakları üşütme!",
          "Palandöken ayazı inmiş dadaş; nefesin buharlaşıyor, eldivensiz dışarı çıkma!",
          "Hava sert dadaş, tam soba başı havası; dışarı işin varsa sıkı sarın da öyle git!",
          "Gece ayazı fena dadaş; arabada antifriz ve cam suyunu ihmal etme!"
        ],
        wind: [
          "Dadaş, rüzgar bugün pek sert esiyor; şapkana sahip çık, açık alanda savrulmayalım!",
          "Hele bu rüzgar adamı yerinden oynatır dadaş; rüzgarlığı çek, tedbirli yürü!",
          "Rüzgar bugün hızını alamamış dadaş; kapıyı pencereyi sağlama al!",
          "Sert esiyor dadaş; açık alanda ve yüksek yerlerde dikkatli ol!",
          "Yel bugün sert yokluyor dadaş; hafif eşyaları balkonda bırakma!"
        ],
        rain: [
          "Dadaş, bulutlar toplanmış yağmur geliyor; şemsiyeni al da ıslanıp üşütme!",
          "Hele gökyüzü kapandı dadaş; yağmurluğu çek, yollarda takip mesafesini koru!",
          "Yağış kapıda dadaş; su geçirmez ayakkabıyı giy, ıslanmaya mahal verme!",
          "Bugün hava yağmurlu dadaş; şemsiyeyi evde unutma!",
          "Gökyüzü bereketli dadaş; yağmurluğunu yanına almadan yola çıkma!"
        ],
        hot: [
          "Dadaş, güneş bugün pek yakıyor; gölgeden ayrılma, bol bol su iç!",
          "Hele bu sıcakta öğlen güneşe çıkılır mı dadaş; serin yerde dur, kendini yorma!",
          "Hava bayağı sıcak dadaş; açık renk kıyafet giy, suyunu eksik etme!",
          "Güneş tepede dadaş; şapkanı tak, gölgeyi kolla!",
          "Sıcaklık artmış dadaş; bol sıvı tüket, serin yerleri tercih et!"
        ],
        mild: [
          "Dadaş, hava tam kıvamında; ne üşütür ne terletir, çık dışarı temiz havanın tadını çıkar!",
          "Hele bugün hava pek güzel dadaş; bir yürüyüş yapıp çay içmenin tam vakti!",
          "Gökyüzü açık, hava ılıman dadaş; akşam serinliğine ince bir hırka al yeter!",
          "Bugün hava tam dadaş havası; keyfini sür, planlarını erteleme!",
          "Hava mis gibi açmış dadaş; yürüyüş için bundan iyi fırsat olmaz!"
        ]
      },
      {
        region: "Çarşamba • Kars Ağzı",
        snow: [
          "Gardaş, Sarıkamış'ın karı gelmiş; kalın giyin, yollarda gizli buzlanmaya dikkat et!",
          "Her yer bembeyaz olmuş gardaş; sıcak çayını iç, dışarı çıkacaksan botları çek!",
          "Kar yağışı başlamış gardaş; atkını bereni takmadan sakın dışarı çıkma!",
          "Kış masalı başlamış gardaş ama zemin kaygan; adımına dikkat et!",
          "Kar taneleri uçuşuyor gardaş; sıkı giyin, ayaza yenilme!"
        ],
        cold: [
          "Gardaş, dışarısı dondurucu soğuk; lahana gibi kat kat giyin, ayaza yenilme!",
          "Bugün hava bayağı keskin gardaş; bereyi eldiveni unutma, akşam buzlanmaya dikkat!",
          "Sarıkamış soğuğu yokluyor gardaş; kalın montunu giy, arabada cam suyunu kontrol et!",
          "Ayaz kulakları ısırıyor gardaş; sıkı giyinmeden kapıdan adım atma!",
          "Dışarısı buz kesmiş gardaş; sıcak çayını eksik etme, katmanlı giyin!"
        ],
        wind: [
          "Gardaş, rüzgar bugün pek hızlı esiyor; şapkana sahip çık, açık alanda dikkatli ol!",
          "Sert bir rüzgar var gardaş; rüzgarlığını giy, çatı ve ağaç altlarından uzak dur!",
          "Rüzgar bugün durmak bilmiyor gardaş; balkondaki hafif eşyaları içeri al!",
          "Hava rüzgarlı gardaş; dışarıda yürürken tedbirini elden bırakma!",
          "Rüzgar sert esiyor gardaş; açık alanda tedbirli ol!"
        ],
        rain: [
          "Gardaş, yağmur bulutları toplanmış; şemsiyeni yanına almadan yola çıkma!",
          "Gökyüzü bugün yağışlı gardaş; yağmurluğu çek, yollarda su birikintisine dikkat et!",
          "Yağmur geliyor gardaş; ıslanıp hasta olma, tedbirli çık!",
          "Şemsiyesiz çıkma gardaş; bugün gökyüzü bereketli!",
          "Yağış geçişi var gardaş; su geçirmez ayakkabını giymeyi unutma!"
        ],
        hot: [
          "Gardaş, güneş bugün pek sıcak; gölgeyi sev, bol su içmeyi unutma!",
          "Hava bayağı ısınmış gardaş; öğle sıcağında güneşin altında fazla kalma!",
          "Sıcaklık yükselmiş gardaş; açık renk giyin, suyunu yanından ayırma!",
          "Güneş bugün cömert davranmış gardaş; şapkanı tak, serin yerleri tercih et!",
          "Hava sıcak gardaş; bol su iç, gölgeden şaşma!"
        ],
        mild: [
          "Gardaş, hava tam kıvamında; ne terletir ne dondurur, dışarı çıkıp keyfini sür!",
          "Bugün hava mis gibi gardaş; şöyle güzel bir yürüyüş ve çay molası için harika gün!",
          "Ne üşütür ne bunaltır gardaş; akşam serinliğine ince bir ceket al yeter!",
          "Hava bugün pek güzel gardaş; dışarı çıkıp temiz havanın tadını çıkar!",
          "Gökyüzü açık gardaş; dışarıda vakit geçirmek için şahane bir gün!"
        ]
      },
      {
        region: "Perşembe • Kahramanmaraş Ağzı",
        snow: [
          "Gardaşım, Ahır Dağı'nın karı ovaya inmiş; sıkı giyin, yollarda kayıp düşme!",
          "Her yer bembeyaz olmuş gardaşım; salep kaynatma vakti, dışarı çıkacaksan botları çek!",
          "Kar yağışı başlamış gardaşım; atkıyı bereni takmadan kapıdan çıkma!",
          "Başkonuş tarafı bembeyaz gardaşım; zemin kaygan, yolda adımına dikkat et!",
          "Kar taneleri süzülüyor gardaşım; kalın giyin, ayaza kalma!"
        ],
        cold: [
          "Gardaşım, Ahır Dağı'ndan ayaz iniyor; kat kat giyin, akşam gizli buzlanmaya dikkat et!",
          "Bugün hava bayağı keskin gardaşım; bereyi eldiveni unutma, sıkı sarın!",
          "Dışarısı buzluk gibi gardaşım; sıcak bir tarhana çorbası iç, kalın montu çek!",
          "Ayaz kulakları yokluyor gardaşım; arabada cam suyunu ve lastikleri kontrol et!",
          "Hava sert esiyor gardaşım; ince ceketle çıkıp da üşütme!"
        ],
        wind: [
          "Gardaşım, poyraz bugün sert esiyor; şapkana sahip çık, açık alanda dikkatli ol!",
          "Rüzgar bugün hızını alamamış gardaşım; rüzgarlığı giy, tedbirli yürü!",
          "Sert yel var gardaşım; balkondaki hafif eşyaları içeri almayı unutma!",
          "Ahır Dağı yeli yokluyor gardaşım; dışarıda yürürken dikkatli ol!",
          "Rüzgarlı bir gün gardaşım; çatı ve ağaç altlarından uzak dur!"
        ],
        rain: [
          "Gardaşım, bulutlar toplanmış yağmur geliyor; şemsiyeni yanına almadan çıkma!",
          "Gökyüzü bugün bereketli gardaşım; yağmurluğu çek, yollarda su birikintisine dikkat et!",
          "Yağmur kapıda gardaşım; su geçirmez ayakkabıyı giy, ıslanıp üşütme!",
          "Şemsiyesiz çıkana sürpriz var gardaşım; tedbirli yola çık!",
          "Yağış geçişi bekleniyor gardaşım; trafikte takip mesafesini koru!"
        ],
        hot: [
          "Gardaşım, Maraş güneşi bugün mesaiyi abartmış; gölgeyi sev, bol su iç!",
          "Hava fırın gibi gardaşım; tam dondurma havası, öğle sıcağında güneşin altında kalma!",
          "Sıcaklık tavan yapmış gardaşım; açık renk giyin, suyunu yanından ayırma!",
          "Güneş tepede gardaşım; şapkanı gözlüğünü tak, serin yerden şaşma!",
          "Bugün sıcak bayağı etkili gardaşım; bol sıvı tüket, kendini yorma!"
        ],
        mild: [
          "Gardaşım, hava tam kıvamında; ne terletir ne dondurur, çık dışarı keyfini sür!",
          "Bugün hava mis gibi gardaşım; şöyle bir yürüyüş yapıp çay içmenin tam zamanı!",
          "Ne üşütür ne bunaltır gardaşım; akşam serinliğine ince bir ceket al yeter!",
          "Gökyüzü cömert davranmış gardaşım; planlarını hiç erteleme!",
          "Hava şahane gardaşım; temiz havanın tadını çıkar!"
        ]
      },
      {
        region: "Cuma • Karadeniz Ağzı",
        snow: [
          "Uşağum, yaylaların karı sahile inmiş; kalın giyin, buzda kayıp da horon tepmeyelim!",
          "Ha bu kar yağışı fena bastırdı uşağum; sobayı yak, dışarı çıkacaksan botları çek!",
          "Her yer bembeyaz oldu uşağum; atkıyı bereni takmadan kapıdan adım atma!",
          "Kış kendini gösterdi uşağum; yollar kaygan, adımına sahip çık!",
          "Lapa lapa yağıyor uşağum; sıcak çayını demle, sıkı giyin!"
        ],
        cold: [
          "Uşağum, dışarısı jilet gibi kesiyor; lahana gibi kat kat giyin, ayaza yenilme!",
          "Ha bu soğukta ince ceketle gezilir mi uşağum; kalın montu sırtına geçir!",
          "Ayaz kulakları ısırıyor uşağum; bereyi eldiveni unutma, akşam buzlanmaya dikkat!",
          "Hava bayağı sert uşağum; arabada cam suyunu kontrol et, tedbirli çık!",
          "Soğuk iliklere işliyor uşağum; sıkı sarınmadan sokağa çıkma!"
        ],
        wind: [
          "Uşağum, denizden sert rüzgar vuruyor; şapkana sahip çık, uçuşa geçmeyelim!",
          "Ha bu rüzgar adamı yerinden oynatır uşağum; rüzgarlığı çek, dikkatli yürü!",
          "Rüzgar bugün çok hırçın uşağum; balkondaki hafif eşyaları içeri al!",
          "Fırtına tadında esiyor uşağum; çatı ve ağaç altlarından uzak dur!",
          "Sert rüzgar var uşağum; açık alanda tedbirini elden bırakma!"
        ],
        rain: [
          "Uşağum, bulutlar yine musluğu açtı; şemsiyeni evde unutursan ıslanma garantili!",
          "Ha bu yağmur duracak gibi değil uşağum; yağmurluğu çek, su birikintisine dikkat!",
          "Gökyüzü bugün çok bereketli uşağum; su geçirmez ayakkabıyı giy!",
          "Şemsiyesiz çıkma uşağum; iki dakikada sucuk olursun!",
          "Yağış kapıda uşağum; yollarda takip mesafesini koru, ıslanıp üşütme!"
        ],
        hot: [
          "Uşağum, güneş bugün mesaiyi abartmış; gölgeyi sev, bol su iç!",
          "Ha bu sıcakta öğlen güneşe çıkılır mı uşağum; serin yerde dur!",
          "Hava bayağı bunaltıcı uşağum; açık renk kıyafet giy, suyunu eksik etme!",
          "Güneş tepede uşağum; şapkanı tak, gölgeden şaşma!",
          "Sıcaklık yükselmiş uşağum; bol sıvı tüket, kendini yorma!"
        ],
        mild: [
          "Uşağum, hava tam kıvamında; ne terletir ne dondurur, çık dışarı keyfini çıkar!",
          "Ha bugün hava mis gibi uşağum; bir yürüyüş yapıp çay içmenin tam vakti!",
          "Ne üşütür ne bunaltır uşağum; akşam serinliğine ince bir hırka al yeter!",
          "Gökyüzü bugün pek güler yüzlü uşağum; planlarını erteleme!",
          "Hava şahane açmış uşağum; temiz havanın tadını çıkar!"
        ]
      },
      {
        region: "Cumartesi • Ege Ağzı",
        snow: [
          "Gari, dağların karı buralara kadar gelmiş; sıkı giyin, yollarda kayıp düşmeyelim!",
          "Her yer bembeyaz olmuş gari; sıcak salep veya çayını al, dışarı çıkacaksan botları çek!",
          "Kar yağışı başlamış gari; atkıyı bereni takmadan sakın kapıdan çıkma!",
          "Kış sürprizi geldi gari; zemin kaygan, yolda adımına dikkat et!",
          "Lapa lapa yağıyor gari; kalın giyin, ayaza yenilme!"
        ],
        cold: [
          "Gari, dışarısı buzluk gibi kesiyor; lahana gibi kat kat giyin, akşam buzlanmaya dikkat!",
          "Bu ayazda incecik çıkılır mı gari; kalın montu çek, kulakları üşütme!",
          "Hava bayağı sert gari; bereyi eldiveni unutma, sıkı sarın!",
          "Ayaz yokluyor gari; arabada cam suyunu kontrol et, akşam soğuğuna kalma!",
          "Soğuk iyice bastırdı gari; katmanlı giyinip kendini koru!"
        ],
        wind: [
          "Gari, rüzgar bugün pek hızlı esiyor; şapkana sahip çık, açık alanda uçmayalım!",
          "Sert meltem değil bildiğin fırtına var gari; rüzgarlığı çek, dikkatli yürü!",
          "Rüzgar bugün durmak bilmiyor gari; balkondaki hafif eşyaları içeri al!",
          "Hava rüzgarlı gari; çatı ve ağaç altlarından uzak dur!",
          "Rüzgar saç baş bırakmıyor gari; tedbirli ol!"
        ],
        rain: [
          "Gari, bulutlar musluğu açıyor; şemsiyeni evde unutursan ıslanma garantili!",
          "Yağmur bulutları toplanmış gari; yağmurluğu çek, yollarda su birikintisine dikkat!",
          "Gökyüzü bugün bereketli gari; su geçirmez ayakkabıyı giy!",
          "Şemsiyesiz çıkma gari; ıslanıp üşütmeyelim!",
          "Yağış kapıda gari; trafikte takip mesafesini koru!"
        ],
        hot: [
          "Gari, güneş bugün mesaiyi abartmış; gölgeyi sev, bol su iç!",
          "Asfalt bile terliyor gari; açık renk kıyafet giy, öğle sıcağında güneşin altında kalma!",
          "Tam deniz ve soğuk içecek havası gari; suyunu yanından ayırma!",
          "Güneş tepede gari; şapkanı gözlüğünü tak, kendini yorma!",
          "Sıcaklık tavan yapmış gari; serin yerden şaşma!"
        ],
        mild: [
          "Gari, hava tam kıvamında; ne terletir ne dondurur, çık dışarı keyfini sür!",
          "Gökyüzü cömert davranmış gari; şöyle güzel bir sahil yürüyüşü ve kahve için harika gün!",
          "Ne üşütür ne bunaltır gari; akşam serinliğine ince bir hırka al yeter!",
          "Bugün hava durumu bile güler yüzlü gari; planlarını hiç erteleme!",
          "Hava mis gibi açmış gari; temiz havanın tadını çıkar!"
        ]
      }
    ];

    async function loadAllWeatherData(autoName = false, hamKullan = false) {
      state.lastLoadOk = false;
      state.lastTryAt = Date.now();
      if (activeFetchController) {
        activeFetchController.abort();
      }
      activeFetchController = new AbortController();
      const signal = activeFetchController.signal;

      const errBanner = document.getElementById("netErrorBanner");
      errBanner.classList.remove("show");

      renderSavedPins();
      const { lat, lon } = state;
      document.getElementById("locationTitle").textContent = state.name;
      document.getElementById("locationMeta").textContent = `${lat.toFixed(2)}°K, ${lon.toFixed(2)}°D · güncelleniyor...`;
      updateRadarCenter(lat, lon);

      // snow_depth parametresi eklendi (Rain-on-Snow / Kar Örtüsü Üzerine Yağmur analizi için)
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
        `&current=temperature_2m,relative_humidity_2m,apparent_temperature,dew_point_2m,is_day,weather_code,pressure_msl,surface_pressure,wind_speed_10m,wind_direction_10m,wind_gusts_10m,cape,visibility,snow_depth` +
        `&hourly=temperature_2m,precipitation_probability,precipitation,weather_code,pressure_msl,freezing_level_height,cape,visibility,snow_depth,wind_speed_10m` +
        `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,sunrise,sunset` +
        `&models=ecmwf_ifs025,gfs_seamless,icon_seamless,best_match&forecast_days=10&timezone=auto&timeformat=unixtime`;

      const dLat = 0.315;
      const dLon = +(0.315 / Math.cos(lat * Math.PI / 180)).toFixed(4);
      const pts = [
        { dir: "Merkez", lat, lon, center: true },
        { dir: "Kuzey +35km", lat: +(lat + dLat).toFixed(4), lon },
        { dir: "Güney -35km", lat: +(lat - dLat).toFixed(4), lon },
        { dir: "Doğu +35km", lat, lon: +(lon + dLon).toFixed(4) },
        { dir: "Batı -35km", lat, lon: +(lon - dLon).toFixed(4) }
      ];
      const scanUrl = `https://api.open-meteo.com/v1/forecast?latitude=${pts.map(p => p.lat).join(",")}&longitude=${pts.map(p => p.lon).join(",")}&current=temperature_2m,weather_code,wind_speed_10m&daily=precipitation_sum&forecast_days=1&timezone=auto`;

      const ensUrl = `https://ensemble-api.open-meteo.com/v1/ensemble?latitude=${lat}&longitude=${lon}` +
        `&hourly=temperature_2m,precipitation&models=ecmwf_ifs025&forecast_days=3&timezone=auto&timeformat=unixtime`;
      const aqUrl = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}` +
        `&current=european_aqi,pm2_5,pm10,ozone&timezone=auto`;

      try {
        const hamAnahtar = `${lat},${lon}`;
        const hamVar = hamKullan && state.ham && state.ham.anahtar === hamAnahtar;
        // En yakın istasyon: öğrenme arka planda sürer; geç gelirse ekran yeni istek atmadan yeniden çizilir
        const istP = hamVar ? state.ham.istP : istasyonBilgisi(lat, lon).catch(() => null);
        const radarP = hamVar ? state.ham.radarP : radarNokta(lat, lon).catch(() => null);
        const payP = paylariYukle();
        const [tahmin, scanRes, resolved, ensRes, aqRes] = hamVar ? state.ham.veri : await Promise.all([
          tahminGetir(url, lat, lon, signal),
          fetchJsonWithTimeout(scanUrl, { signal }, 11000).catch(() => null),
          autoName ? resolvePlaceName(lat, lon) : Promise.resolve(state.name),
          fetchJsonWithTimeout(ensUrl, { signal }, 11000).catch(() => null),
          fetchJsonWithTimeout(aqUrl, { signal }, 11000).catch(() => null)
        ]);

        const GEC = {};
        const istSonuc = await Promise.race([istP, new Promise(r => setTimeout(() => r(GEC), hamVar ? 300 : 1200))]);
        const radarSonuc = await Promise.race([radarP, new Promise(r => setTimeout(() => r(GEC), hamVar ? 300 : 1200))]);
        await Promise.race([payP, new Promise(r => setTimeout(r, 1500))]);
        if (signal.aborted) return;
        if (!hamVar) {
          if (ensRes) ensRes.hourly = yagisSaatiDuzelt(ensRes.hourly);
          state.ham = { anahtar: hamAnahtar, veri: [tahmin, scanRes, resolved, ensRes, aqRes], istP, radarP };
          state.lastLoadAt = Date.now();
        }
        // Aynı yüklemeye ait geç gelen ölçüm ekranı yeniden çizer (araya başka bir yeniden çizim girse bile)
        const buHam = state.ham, yenidenCiz = x => { if (x && state.ham === buHam) loadAllWeatherData(false, true); };
        if (radarSonuc === GEC && !hamVar) radarP.then(yenidenCiz);
        const radar = radarSonuc === GEC ? null : radarSonuc;
        const istHam = istSonuc === GEC ? null : istSonuc;
        if (istSonuc === GEC && !hamVar) istP.then(yenidenCiz);
        const res = tahmin.res, yedekMi = tahmin.kaynak === "met";
        // Öğrenilen sapma ECMWF/ICON içindir; yedek kaynağa uygulanmaz (son ölçüm düzeltmesi geçerlidir)
        const ist = istHam && yedekMi ? { ...istHam, bilgi: null, sinama: null } : istHam;
        state.lastLoadOk = true;
        state.tz = res.timezone || undefined;

        if (autoName && resolved) {
          state.name = resolved;
          document.getElementById("locationTitle").textContent = state.name;
        }
        const modelElevationM = Math.round(res.elevation ?? 0);
        // GPS yüksekliği yalnızca doğruluk ve tutarlılık koşullarını sağlıyorsa kullanılır
        const yuk = yukseklikDuzeltmesi(state.gpsAltitude, state.gpsAltitudeAcc, modelElevationM);
        const hasGpsAlt = yuk.uygulandi;
        const effectiveElevationM = hasGpsAlt ? state.gpsAltitude : modelElevationM;
        const altDiffM = hasGpsAlt ? yuk.farkM : 0;
        const lapseL = yuk.delta;

        const updatedAt = fmtTime(tahmin.at, state.tz);
        const elevLabel = hasGpsAlt
          ? `GPS rakım ${state.gpsAltitude} m (model ${modelElevationM} m)`
          : `rakım ${modelElevationM} m`;
        document.getElementById("locationMeta").textContent = `${lat.toFixed(2)}°K, ${lon.toFixed(2)}°D · ${elevLabel} · ${updatedAt} güncellendi`;
        const kaynakNotu = document.getElementById("kaynakNotu");
        kaynakNotu.textContent = yedekMi
          ? "🛟 Ana veri kaynağına ulaşılamadı; tahmin yedek kaynaktan (MET Norway). Yağış olasılığı yok, bugünün Y/D değerleri kalan saatlere ait."
          : tahmin.kaynak === "kayit" ? `🛟 Ana veri kaynağına ulaşılamadı; saat ${updatedAt} tarihli kayıtlı tahmin gösteriliyor.` : "";
        kaynakNotu.classList.toggle("show", tahmin.kaynak !== "ana");

        const defs = [
          { key: "ecmwf_ifs025", name: "ECMWF", tag: "Avrupa", color: "#a78bfa" },
          { key: "gfs_seamless", name: "GFS", tag: "ABD", color: "#fb923c" },
          { key: "icon_seamless", name: "ICON", tag: "Almanya", color: "#34d399" },
          { key: "best_match", name: "Karma", tag: "ECMWF + ICON harmanı", color: "#38bdf8", cons: true }
        ];

        const models = defs.map(d => {
          const cur = res.current, s = `_${d.key}`;
          const msl = Number(cur[`pressure_msl${s}`] ?? cur.pressure_msl ?? 1013);
          const surf = Number(cur[`surface_pressure${s}`] ?? cur.surface_pressure ?? msl);
          return {
            ...d,
            temp: +(Number(cur[`temperature_2m${s}`] ?? cur.temperature_2m) + lapseL).toFixed(1),
            app: Math.round(Number(cur[`apparent_temperature${s}`] ?? cur.apparent_temperature) + lapseL),
            wind: Math.round(cur[`wind_speed_10m${s}`] ?? cur.wind_speed_10m),
            pressMsl: Math.round(msl),
            pressSurf: Math.round(surf),
            code: cur[`weather_code${s}`] ?? cur.weather_code,
            min24: Math.round((res.daily[`temperature_2m_min${s}`] || res.daily.temperature_2m_min)[0] + lapseL),
            max24: Math.round((res.daily[`temperature_2m_max${s}`] || res.daily.temperature_2m_max)[0] + lapseL),
            prec24: +Number((res.daily[`precipitation_sum${s}`] || res.daily.precipitation_sum)[0] ?? 0).toFixed(1),
            prob24: (p => (p == null ? null : Math.round(p)))((res.daily[`precipitation_probability_max${s}`] || res.daily.precipitation_probability_max || [])[0])
          };
        });

        const core = models.slice(0, 3);
        // Karma sıcaklık: ECMWF + ICON harmanı (yalnız ICON'a bağımlı best_match yerine; bkz. core.js)
        // Üstüne: yakın istasyondan öğrenilen sapma ve son ölçüm (bkz. istasyon.js)
        const bestSaat = res.hourly.temperature_2m_best_match || res.hourly.temperature_2m || [];
        const hamKarma = (karmaDizi(res.hourly, "temperature_2m") || bestSaat).map((v, i) => (v != null ? v : bestSaat[i] ?? null));
        const duz = istasyonlaDuzelt(res.hourly, hamKarma, ist, modelElevationM, Date.now() / 1000);
        const harman = karmaAgirlikliDeger({ ecmwf: models[0].temp, gfs: models[1].temp, icon: models[2].temp });
        const karmaTemp = harman == null ? null : Math.round((harman + duz.simdiFark) * 10) / 10;
        if (karmaTemp != null) {
          // Hissedilen sıcaklık da aynı kaymayla güncellenir
          models[3].app = Math.round(models[3].app + (karmaTemp - models[3].temp));
          models[3].temp = karmaTemp;
        }
        // Günlük en yüksek/en düşük de aynı harmandan (eksik günde best_match)
        const gunlukKarma = base => {
          const k = karmaDizi(res.daily, base);
          const b = res.daily[`${base}_best_match`] || res.daily[base] || [];
          const tur = base.endsWith("max") ? "max" : "min";
          return b.map((v, i) => gunlukKaydir(res.hourly.time || [], hamKarma, duz.dizi, (res.daily.time || [])[i], k && k[i] != null ? k[i] : v, tur));
        };
        const gunlukMin = gunlukKarma("temperature_2m_min"), gunlukMax = gunlukKarma("temperature_2m_max");
        const ogrenmeAcik = !!(ist && ist.sinama && ist.sinama.kullan) && !yedekMi;
        const payYaz = [["ECMWF", "ecmwf"], ["ICON", "icon"], ["GFS", "gfs"]].filter(([, k]) => KARMA_SICAKLIK_AGIRLIK[k] >= 0.01).map(([a, k]) => `${a} %${Math.round(KARMA_SICAKLIK_AGIRLIK[k] * 100)}`).join(" + ");
        models[3].tag = payYaz;
        if (ogrenmeAcik) models[3].tag = "ECMWF + ICON + istasyon";
        models[3].min24 = Math.round(gunlukMin[0] + lapseL);
        models[3].max24 = Math.round(gunlukMax[0] + lapseL);
        const best = models[3];
        const gorusler = res.hourly.visibility_best_match || res.hourly.visibility || [];
        for (const k of ["weather_code_best_match", "weather_code"]) if (res.hourly[k]) res.hourly[k] = res.hourly[k].map((v, i) => sisKodu(v, gorusler[i]));
        best.code = sisKodu(best.code, res.current.visibility_best_match ?? res.current.visibility);
        // Şu an yağış ölçülüyorsa (radar ya da 15 km içindeki havalimanı, en çok 75 dk önce) modelin yerine ölçüm yazılır
        const olc = ist && ist.olcum, olcTaze = olc && ist.istasyon.km <= 15 && Date.now() / 1000 - olc.ts < 75 * 60, metar = olcTaze ? metarYagis(olc.wx) : null;
        const gozlem = simdikiYagis(best.code, metar, radar, best.temp);
        if (gozlem) best.code = gozlem.kod;
        else if (olcumKuru(best.code, olcTaze && olc.kuru, radar)) best.code = 3;
        const tempSpread = +(Math.max(...core.map(m => m.temp)) - Math.min(...core.map(m => m.temp))).toFixed(1);
        const precSpread = +(Math.max(...core.map(m => m.prec24)) - Math.min(...core.map(m => m.prec24))).toFixed(1);
        const probSpread = Math.round(Math.max(...core.map(m => m.prob24)) - Math.min(...core.map(m => m.prob24)));
        const windSpread = Math.round(Math.max(...core.map(m => m.wind)) - Math.min(...core.map(m => m.wind)));

        const alignedTemp = alignEnsemble(ensRes && ensRes.hourly, "temperature_2m", res.hourly.time || []);
        const alignedPrec = alignEnsemble(ensRes && ensRes.hourly, "precipitation", res.hourly.time || []);

        // Saatlik zirve sıcaklık zaman kayması (Phase Error / Spread)
        const hourlyTimes = res.hourly.time || [];
        let nowIdx = hourlyTimes.findIndex(t => t * 1000 >= Date.now() - 3600000);
        if (nowIdx < 0) nowIdx = 0;

        const peakTempHours = core.map(m => {
          const arr = (res.hourly[`temperature_2m_${m.key}`] || res.hourly.temperature_2m || []).slice(nowIdx, nowIdx + 24);
          if (!arr.length) return 0;
          let maxI = 0;
          arr.forEach((v, idx) => { if (v > arr[maxI]) maxI = idx; });
          return maxI;
        });
        const phaseSpreadHours = peakTempHours.length ? (Math.max(...peakTempHours) - Math.min(...peakTempHours)) : 0;

        const score = Math.round(Math.max(38, Math.min(99,
          100
          - Math.min(25, tempSpread * 5.0)
          - Math.min(25, precSpread * 3.0)
          - Math.min(14, probSpread * 0.22)
          - Math.min(12, windSpread * 0.7)
          - Math.min(14, phaseSpreadHours * 2.2)
        )));

        const modelLo = Math.round(Math.min(...core.map(m => m.temp)));
        const modelHi = Math.round(Math.max(...core.map(m => m.temp)));
        const consTemp = best.temp;

        // Yükseklik düzeltmesi (lapseL) artık tüm sıcaklık değerlerine (hero, hibrit, modeller, saatlik, 10 gün) uygulanır
        const lapsePill = document.getElementById("lapsePill");
        const effectiveTemp = consTemp;
        if (lapseL !== 0) {
          const signDelta = lapseL > 0 ? `+${lapseL}` : `${lapseL}`;
          lapsePill.textContent = `⛰️ Yükseklik Düzeltmesi (GPS ${state.gpsAltitude} m, model ${modelElevationM} m): ${signDelta}°C • tüm değerlere uygulandı`;
          lapsePill.classList.add("show");
        } else {
          lapsePill.classList.remove("show");
        }

        state.weatherCode = best.code;

        // 0°C İzotermi Yüksekliği & Kar Örtüsü Üzerine Yağmur (Rain-on-Snow) Analizi
        const flArr = res.hourly.freezing_level_height_best_match || res.hourly.freezing_level_height || [];
        // Veri yoksa değer uydurulmaz: ekranda "—" görünür, kar/yağmur sınırı uyarısı verilmez
        const currentFreezingM = flArr[nowIdx] == null ? null : Math.round(Number(flArr[nowIdx]));
        const freezingDiffM = currentFreezingM == null ? Infinity : currentFreezingM - effectiveElevationM;
        const hasPrecipNowOrSoon = isRain(best.code) || isSnow(best.code) || best.prob24 >= 45 || best.prec24 >= 1.5;
        const snowPhaseRisk = hasPrecipNowOrSoon && freezingDiffM <= 300;
        // Yüzey sıcaklığı da donma eşiğinde olmalı (aksi halde çisenti/yağmur "kar" olarak gösterilmez)
        const strongSnowPhase = strongSnowPhaseFlag(hasPrecipNowOrSoon, freezingDiffM, effectiveTemp);

        // Kar örtüsü derinliği (metre -> cm)
        const snowDepthCurM = Number(res.current.snow_depth_best_match ?? res.current.snow_depth ?? 0);
        const snowDepthHourly = (res.hourly.snow_depth_best_match || res.hourly.snow_depth || []).slice(nowIdx, nowIdx + 24);
        const snowDepthMaxM = snowDepthHourly.length ? Math.max(snowDepthCurM, ...snowDepthHourly.map(v => Number(v || 0))) : snowDepthCurM;
        const snowDepthCm = Math.round(snowDepthMaxM * 100);

        const liquidRainExpected = isRain(best.code) || (!isSnow(best.code) && best.prec24 >= 2.0 && best.prob24 >= 40);
        const warmEnoughForMelt = freezingDiffM > 150 || effectiveTemp > 1.5;
        const rainOnSnowRisk = snowDepthMaxM >= 0.02 && liquidRainExpected && warmEnoughForMelt;

        // Sonraki 2 saat (hem hero etiketi hem özet metni aynı değeri kullanır)
        const nearSummary = nearTermSummary(
          res.hourly.precipitation_best_match || res.hourly.precipitation || [],
          res.hourly.precipitation_probability_best_match || res.hourly.precipitation_probability || [],
          nowIdx, 2, 40
        );
        const yagisHizi = nearSummary ? nearSummary.sum / nearSummary.hours : null;
        // Hero etiketi: 2 saatlik özet ile yağışın başladığı ilk saatlerin en yükseği (12 saatlik özetle tutarlı olsun)
        const precArr = res.hourly.precipitation_best_match || res.hourly.precipitation || [];
        const ilkSaatHizi = ilkSaatlerYagisHizi(precArr, nowIdx, 2);
        const heroHiz = Math.max(yagisHizi ?? 0, ilkSaatHizi ?? 0);
        const topluluk = ensembleRainProb(alignedPrec, nowIdx, 2, 0.2);
        const heroKod = gozlem ? gozlem.kod : kardanKodu(tutarliYagisKodu(best.code, heroHiz), effectiveTemp, heroHiz);

        // Gündüz/gece: verilen andaki yerel güneş doğuş-batışına göre (astronomik hesap).
        // Kutup gündüzü/gecesinde hesap yapılamazsa gündüz varsayılır.
        const utcOffS = Number(res.utc_offset_seconds) || 0;
        const isDayAt = ms => {
          const loc = new Date(ms + utcOffS * 1000);
          const dayMs = Date.UTC(loc.getUTCFullYear(), loc.getUTCMonth(), loc.getUTCDate(), 12);
          const sun = sunTimesUTC(lat, lon, dayMs);
          if (!sun) return true;
          return ms >= sun.rise && ms <= sun.set;
        };
        const isDayNow = isDayAt(Date.now());
        // Arka plan sahnesi, ekranda yazan durumla aynı kod ve gündüz/gece bilgisini kullanır
        state.isDay = isDayNow ? 1 : 0;
        state.themeKey = themeFor(heroKod, isDayNow);
        applyTheme(state.themeKey);

        // 12 saatlik şerit (hero ile aynı saatlik veriden)
        // Şerit sıcaklıkları da aynı harman (eksik saatlerde best_match'e düşer)
        const karmaSaat = duz.dizi;
        const karmaHourly = karmaSaat
          ? { ...res.hourly, temperature_2m_best_match: karmaSaat.map((v, i) => (v != null ? v : bestSaat[i])) }
          : res.hourly;
        // Yükseklik düzeltmesi şeride de uygulanır (hero ile aynı sıcaklık görünsün)
        const seritHourly = { ...karmaHourly, temperature_2m_best_match: (karmaHourly.temperature_2m_best_match || karmaHourly.temperature_2m || []).map(v => (v == null ? v : Number(v) + lapseL)) };
        const serit = saatlikSerit(seritHourly, nowIdx, 12, state.tz, ms => fmtTime(ms, state.tz), isDayAt);
        if (gozlem && serit[0]) serit[0].simge = saatSimgesi(gozlem.kod, isDayNow);
        document.getElementById("hourStrip").innerHTML = serit.map(x => `
          <div class="hs-item">
            <div class="hs-t">${escHtml(x.zaman)}</div>
            <div class="hs-i" aria-hidden="true">${x.simge}</div>
            <div class="hs-p">${x.yagisYuzde > 0 ? "%" + x.yagisYuzde : "&nbsp;"}</div>
            <div class="hs-m">${mmEtiket(x.mm) || "&nbsp;"}</div>
            <div class="hs-r">${x.ruzgar == null ? "—" : "💨 " + x.ruzgar + " km/sa"}</div>
            <div class="hs-s">${Number.isFinite(x.sicaklik) ? x.sicaklik + "°" : "—"}</div>
          </div>`).join("");
        const yagisCum = yagisCumlesi(yagisPenceresi(serit));
        document.getElementById("stripHeadline").textContent = onOnRiviBasligi(serit, gozlem ? "olcum" : isRain(heroKod) || isSnow(heroKod) || (topluluk != null && topluluk >= 40 && "topluluk")) + "." + (yagisCum ? " " + yagisCum : "");
        document.getElementById("stripNote").textContent = `${yedekMi ? "Yedek kaynakta yağış olasılığı yok, yalnızca miktar gösterilir." : "Yağış %, modelin olasılık tahminidir."} Bugün toplam yağış: ${best.prec24} mm.`;

        // Yağış ne zaman geliyor: üç modelin gün gün oyu (bkz. core.js)
        const yGun = yagisGunleri(res.hourly, nowIdx, utcOffS);
        const gelis = yagisGelisi(yGun, state.tz, !!gozlem || isRain(heroKod) || isSnow(heroKod), !!yagisCum);
        document.getElementById("gelisBaslik").textContent = gelis ? gelis.baslik : "Yağış günü için yeterli veri yok.";
        document.getElementById("gelisNot").textContent = gelis ? gelis.not : "";
        document.getElementById("gelisGunler").innerHTML = yGun.map(d => `
          <div class="hs-item${d.yagis ? " yagisli" : ""}">
            <div class="hs-t">${d.g === 0 ? "Bugün" : escHtml(new Intl.DateTimeFormat("tr-TR", { weekday: "short", day: "numeric", timeZone: state.tz }).format(new Date(d.ms)))}</div>
            <div class="hs-i" aria-hidden="true">${d.yagis ? (d.kar ? "❄️" : "🌧️") : d.oy ? "🌦️" : "·"}</div>
            <div class="hs-p">${d.oy}/${d.n}</div>
          </div>`).join("");
        document.getElementById("gelisAciklama").textContent = yGun.length ? `${yedekMi ? "Yedek kaynakta tek tahmin var." : "Sayı, o gün yağış diyen modelleri gösterir (2/3: üç modelden ikisi)."} 4. günden sonrası kesin değildir, yalnızca fikir verir.` : "";

        // Hero & Özet
        document.getElementById("heroTemp").textContent = `${Math.round(effectiveTemp)}°`;
        document.getElementById("heroCond").textContent = `${heroSimgesi(heroKod, isDayNow, getWmoEmoji(heroKod))} ${getWmoText(heroKod)}`;
        document.getElementById("heroSub").textContent = `Hissedilen ${best.app}° • Y: ${best.max24}° D: ${best.min24}°${yedekMi ? "" : ` • Modeller ${modelLo}° ~ ${modelHi}°`}`;
        document.getElementById("hybridTempVal").textContent = `${best.temp}°`;
        document.getElementById("hybridConsistencyText").textContent = yedekMi ? "Tek kaynak: MET Norway" : `Uyum İndeksi (sezgisel) %${score}`;
        document.getElementById("heroFreezingPill").textContent = `0°C İzotermi: ${currentFreezingM ?? "—"} m`;

        const catKey = tavsiyeTuru({
          kar: isSnow(best.code) || strongSnowPhase, sicaklik: effectiveTemp, hissedilen: best.app, ruzgar: best.wind,
          yagis: best.prec24 >= 3 || rainOnSnowRisk || isRain(heroKod)
        });
        state.lastCatKey = catKey;
        state.lastConsTemp = effectiveTemp;
        state.lastFeels = best.app;
        // Özet kartı ve bildirim, ekranda yazan durumla aynı simgeyi kullanır (gece güneş görünmesin)
        state.lastIcon = heroSimgesi(heroKod, isDayNow, getWmoEmoji(heroKod));

        function applyCurrentAdvice() {
          const allMsgs = filterAdviceMsgs(DIALECT_DAYS.flatMap(pack => pack[state.lastCatKey]), state.lastCatKey, state.lastConsTemp, state.lastFeels);
          let msg = allMsgs[Math.floor(Math.random() * allMsgs.length)];
          if (allMsgs.length > 1 && state.lastSummary && msg === state.lastSummary.advice) {
            msg = allMsgs[(allMsgs.indexOf(msg) + 1) % allMsgs.length];
          }
          document.getElementById("dailyAdviceMain").textContent = msg;
          state.lastSummary = { icon: state.lastIcon, temp: state.lastConsTemp, advice: msg };
        }
        window._applyCurrentAdvice = applyCurrentAdvice;
        applyCurrentAdvice();

        document.getElementById("adviceIcon").textContent = rainOnSnowRisk ? "🌊" : strongSnowPhase ? "🌨️" : state.lastIcon;
        const snowNote = snowDepthCm > 0 ? ` • Model kar örtüsü (doğrulanmadı): ${snowDepthCm} cm` : "";
        state.lastNear = nearSummary;
        state.rainSoon = rainSoonHyst(localStorage.getItem("hava_rain_state") === "1", nearSummary, topluluk, 40, 25);
        localStorage.setItem("hava_rain_state", state.rainSoon ? "1" : "0");
        state.rainSoonText = (gozlem ? `📡 Şu an yağış ölçülüyor (${gozlem.kaynak}) • ` : "") + kisaYakinTakip(nearSummary, topluluk, isRain(heroKod) || isSnow(heroKod), gozlem ? gozlem.siddet : 0);
        document.getElementById("nearTrackDetail").textContent = state.rainSoonText;

        const phaseStrip = document.getElementById("phaseAlertStrip");
        phaseStrip.classList.remove("show", "danger");
        if (rainOnSnowRisk) {
          phaseStrip.textContent = `🌊 Olası kar üstü yağmur: model tahminine göre zeminde ~${snowDepthCm} cm kar örtüsü var ve yağmur (~${best.prec24} mm/24 sa) bekleniyor. Kar erimesi ve yüzeysel akış olası; gözlemle doğrulanmalı.`;
          phaseStrip.classList.add("show");
        } else if (snowPhaseRisk && !isSnow(best.code)) {
          phaseStrip.textContent = snowPhaseMessage(currentFreezingM, effectiveElevationM, effectiveTemp);
          phaseStrip.classList.add("show");
        }

        // Saatlik Spaghetti Sıcaklık Eğrisi
        renderTempCurve(karmaHourly, nowIdx, { lapse: lapseL, members: alignedTemp });
        renderIstasyon(ist, ogrenmeAcik);

        // CAPE ve Görüş Mesafesi + Günlük Yaşam Kartları
        // Gösterge ile şerit aynı kaynaktan okunsun: şeritteki şimdiki saat (saatlik veri).
        // Saatlik veri yoksa anlık (current) değere düşülür.
        const saatlikRuzgar = serit && serit[0] && serit[0].ruzgar != null ? serit[0].ruzgar : null;
        const windVal = saatlikRuzgar ?? best.wind;
        // Hamle: çarpansız ECMWF değeri. Kahramanmaraş'ta 81 gün ERA5 ile karşılaştırmada günlük en yüksek hamle hatası:
        // ECMWF 5,1; ICON 8,2; eski yöntem (ICON × 1,72) 9,5 km/sa. ERA5 istasyon değil, yeniden analizdir.
        const gustHam = res.current.wind_gusts_10m_ecmwf_ifs025 ?? res.current.wind_gusts_10m_best_match ?? res.current.wind_gusts_10m;
        const gustVal = gustHam == null ? null : Math.max(windVal, Math.round(Number(gustHam)));
        const humidVal = Math.round(res.current.relative_humidity_2m_best_match ?? res.current.relative_humidity_2m ?? 60);
        const dewVal = +Number(res.current.dew_point_2m_best_match ?? res.current.dew_point_2m ?? (consTemp - 4)).toFixed(1);

        const capeNow = Math.round(Number(res.current.cape_best_match ?? res.current.cape ?? 0));
        const capeHourlySlice = (res.hourly.cape_best_match || res.hourly.cape || []).slice(nowIdx, nowIdx + 24);
        const capeMax24 = capeHourlySlice.length ? Math.round(Math.max(capeNow, ...capeHourlySlice.map(v => Number(v || 0)))) : capeNow;

        // Görüş: önce saatlik veri (şu anki saat), yoksa anlık değer. Veri yoksa varsayım yapılmaz.
        const visHourly = res.hourly.visibility_best_match || res.hourly.visibility || [];
        const visRawM = visHourly[nowIdx] ?? res.current.visibility_best_match ?? res.current.visibility;
        const visClass = visibilityClass(visRawM);
        const visKm = visClass === "none" ? null : +(Number(visRawM) / 1000).toFixed(1);

        const wearStatus = (effectiveTemp <= 2 || strongSnowPhase)
          ? { label: "Kalın Mont", cls: "badge-bad", sub: `Hissedilen ${best.app}°` }
          : effectiveTemp <= 12 ? { label: "Katmanlı Giyim", cls: "badge-warn", sub: "Serin / rüzgarlı" }
          : { label: "Hafif Kıyafet", cls: "badge-good", sub: `Ilık (${Math.round(effectiveTemp)}°)` };

        const walkStatus = rainOnSnowRisk
          ? { label: "Su Birikintisi / Çamur", cls: "badge-bad", sub: `Kar erimesi + ${best.prec24} mm yağış` }
          : (isRain(best.code) || isSnow(best.code) || snowPhaseRisk)
          ? { label: "Şemsiye / Tedbir", cls: "badge-warn", sub: best.prob24 == null ? `Bugün ${best.prec24} mm` : `Yağış %${best.prob24}` }
          : windVal >= 35 ? { label: "Rüzgarlı", cls: "badge-warn", sub: `${windVal} km/sa rüzgar` }
          : (visClass === "fog" || best.code === 45 || best.code === 48) ? { label: "Sisli", cls: "badge-warn", sub: "Görüş düşük olabilir" }
          : Number(best.app) <= 0 ? { label: "Çok Soğuk", cls: "badge-warn", sub: `Hissedilen ${best.app}°` }
          : Number(best.app) <= 2 ? { label: "Uygun", cls: "badge-good", sub: `Hissedilen ${best.app}° • sıkı giyinin` }
          : Number(best.app) >= 35 ? { label: "Çok Sıcak", cls: "badge-warn", sub: `Hissedilen ${best.app}°` }
          : { label: "Çok Uygun", cls: "badge-good", sub: "Açık hava keyfi" };

        const roadStatus = rainOnSnowRisk
          ? { label: "Erime & Yüzey Akışı", cls: "badge-bad", sub: `Model kar örtüsü ~${snowDepthCm} cm + yağmur` }
          : (effectiveTemp <= 1 || isSnow(best.code) || strongSnowPhase || visClass === "fog")
          ? { label: visClass === "fog" ? "Düşük Görüş / Sis" : "Buzlanma / Kar Riski", cls: "badge-bad", sub: `Görüş ${visKm ?? "—"} km • ${effectiveTemp}°` }
          : isRain(best.code) ? { label: "Islak Zemin", cls: "badge-warn", sub: "Takip mesafesini koru" }
          : { label: "Açık", cls: "badge-good", sub: `Görüş ${visKm ?? "—"} km • Kuru yol` };

        document.getElementById("lifestyleGrid").innerHTML = `
          <div class="life-item">
            <div class="life-left"><div class="life-icon">🧥</div><div><div class="life-name">Giyim Önerisi</div><div class="life-sub">${wearStatus.sub}</div></div></div>
            <span class="life-badge ${wearStatus.cls}">${wearStatus.label}</span>
          </div>
          <div class="life-item">
            <div class="life-left"><div class="life-icon">🚶</div><div><div class="life-name">Yürüyüş &amp; Dışarı</div><div class="life-sub">${walkStatus.sub}</div></div></div>
            <span class="life-badge ${walkStatus.cls}">${walkStatus.label}</span>
          </div>
          <div class="life-item">
            <div class="life-left"><div class="life-icon">🚗</div><div><div class="life-name">Yol &amp; Sürüş</div><div class="life-sub">${roadStatus.sub}</div></div></div>
            <span class="life-badge ${roadStatus.cls}">${roadStatus.label}</span>
          </div>
        `;

        const capeVar = (res.hourly.cape_best_match || res.hourly.cape || []).some(v => v != null);
        const capeStatus = !capeVar ? { label: "Veri yok", cls: "badge-warn", sub: "CAPE verisi alınamadı" }
          : capeMax24 >= 800
          ? { label: "Yüksek Kararsızlık", cls: "badge-bad", sub: `24s Tepe: ${capeMax24} J/kg • Sağanak potansiyeli yüksek` }
          : capeMax24 >= 300
          ? { label: "Orta Konveksiyon", cls: "badge-warn", sub: `Anlık ${capeNow} • 24s Tepe: ${capeMax24} J/kg` }
          : { label: "Kararlı Atmosfer", cls: "badge-good", sub: `CAPE: ${capeNow} J/kg (24s maks ${capeMax24})` };

        const visStatus = visClass === "none"
          ? { label: "Veri yok", cls: "badge-warn", sub: "Görüş verisi alınamadı" }
          : visClass === "fog"
          ? { label: "Yoğun Sis (<1 km)", cls: "badge-bad", sub: `Görüş mesafesi ${visKm} km • Farları yak` }
          : visClass === "mist"
          ? { label: "Puslu / Sınırlı", cls: "badge-warn", sub: `Görüş mesafesi ${visKm} km` }
          : { label: "Açık Görüş", cls: "badge-good", sub: `Görüş mesafesi ${visKm} km` };

        const aqi = aqRes && aqRes.current ? Number(aqRes.current.european_aqi) : NaN;
        const aqCat = aqiCategory(aqi);
        const aqSub = Number.isFinite(aqi)
          ? `EAQI ${Math.round(aqi)} • PM2.5 ${aqRes.current.pm2_5 ?? "—"} µg/m³ • O₃ ${aqRes.current.ozone ?? "—"} µg/m³`
          : "Hava kalitesi verisi alınamadı";

        document.getElementById("atmosExtraGrid").innerHTML = `
          <div class="life-item">
            <div class="life-left"><div class="life-icon">⚡</div><div><div class="life-name">Konvektif Enerji (CAPE)</div><div class="life-sub">${capeStatus.sub}</div></div></div>
            <span class="life-badge ${capeStatus.cls}">${capeStatus.label}</span>
          </div>
          <div class="life-item">
            <div class="life-left"><div class="life-icon">🌫️</div><div><div class="life-name">Yatay Görüş Mesafesi</div><div class="life-sub">${visStatus.sub}</div></div></div>
            <span class="life-badge ${visStatus.cls}">${visStatus.label}</span>
          </div>
          <div class="life-item">
            <div class="life-left"><div class="life-icon">🫁</div><div><div class="life-name">Hava Kalitesi</div><div class="life-sub">${aqSub}</div></div></div>
            <span class="life-badge ${aqCat.cls}">${aqCat.label}</span>
          </div>
        `;

        // Meteorolojik Rüzgar Akış Vektörü
        const wDir = Math.round(res.current.wind_direction_10m_best_match ?? res.current.wind_direction_10m ?? 0);
        const flowDir = (wDir + 180) % 360;
        document.getElementById("windDirText").textContent = `${degToCompass(wDir)} (${wDir}°) yönünden`;
        document.getElementById("windSpeedBig").innerHTML = `${windVal} <span style="font-size:0.85rem;font-weight:500;">km/sa</span>`;
        document.getElementById("windGustDesc").textContent = `Hamle: ${gustVal ?? "—"} km/sa`;
        // Sakin havada (0 km/sa) yön anlamsız: ok gizlenir, metin "sakin" olarak gösterilir
        const sakin = Number(windVal) === 0;
        document.getElementById("windFlowMeta").textContent = sakin
          ? "Sakin: rüzgâr yönü anlamlı değil"
          : `Akış: ${degToCompass(wDir)} → ${degToCompass(flowDir)} (${flowDir}°)`;
        document.getElementById("compassNeedle").setAttribute("transform", `rotate(${flowDir} 36 36)`);
        document.getElementById("compassNeedle").style.opacity = sakin ? "0.25" : "1";

        // Deniz Seviyesi Basıncı (pressure_msl) & 3 Saatlik Eğilim (ΔP/3s)
        const mslSeries = res.hourly.pressure_msl_best_match || res.hourly.pressure_msl || [];
        const pNowMsl = mslSeries[nowIdx] != null ? Number(mslSeries[nowIdx]) : best.pressMsl;
        const p3hAgoMsl = nowIdx >= 3 && mslSeries[nowIdx - 3] != null ? Number(mslSeries[nowIdx - 3]) : pNowMsl;
        const deltaP3h = +(pNowMsl - p3hAgoMsl).toFixed(1);

        let trendTag = "Dengeli";
        let trendColor = "#4ade80";
        if (deltaP3h <= -1.5) { trendTag = "Hızlı Düşüş"; trendColor = "#f87171"; }
        else if (deltaP3h <= -0.6) { trendTag = "Düşüş Eğilimi"; trendColor = "#fbbf24"; }
        else if (deltaP3h >= 1.5) { trendTag = "Hızlı Yükseliş"; trendColor = "#38bdf8"; }
        else if (deltaP3h >= 0.6) { trendTag = "Yükseliş Eğilimi"; trendColor = "#4ade80"; }

        // Model yüzey basıncı, MODELİN kendi yüksekliğiyle karşılaştırılmalı (GPS rakımıyla değil)
        const synoptic = classifySurfacePressure(best.pressSurf, modelElevationM);
        const synopticLabel = synoptic.label;
        document.getElementById("pressureTrendText").textContent = synopticLabel;
        document.getElementById("pressureTrendText").style.color = synopticLabel === "Alçak Basınç" ? "#fbbf24" : synopticLabel === "Yüksek Basınç" ? "#38bdf8" : "#4ade80";

        document.getElementById("pressureBig").innerHTML = `${Math.round(pNowMsl)} <span style="font-size:0.85rem;font-weight:500;">hPa</span>`;
        const signStr = deltaP3h > 0 ? `+${deltaP3h}` : `${deltaP3h}`;
        document.getElementById("pressureDeltaDesc").innerHTML = `ΔP: <b style="color:${trendColor};">${signStr} hPa/3s</b> (${trendTag})`;
        document.getElementById("pressureSurfaceDesc").textContent = `İstasyon yüzeyi: ${best.pressSurf} hPa • ${effectiveElevationM} m`;

        const pAngle = Math.max(-75, Math.min(75, ((pNowMsl - 1013) / 32) * 75));
        document.getElementById("pressureNeedle").setAttribute("transform", `rotate(${pAngle} 39 48)`);

        // Gün Işığı & Gece Ay Kontrolü
        // API'den gelmezse astronomik hesap kullanılır (konumun yerel günü için)
        const apiRise = res.daily.sunrise ? res.daily.sunrise[0] : null;
        const apiSet = res.daily.sunset ? res.daily.sunset[0] : null;
        const localNow = new Date(Date.now() + (Number(res.utc_offset_seconds) || 0) * 1000);
        const localDayMs = Date.UTC(localNow.getUTCFullYear(), localNow.getUTCMonth(), localNow.getUTCDate(), 12);
        const calcSun = sunTimesUTC(lat, lon, localDayMs);
        const sr = typeof apiRise === "number" ? new Date(apiRise * 1000) : (calcSun ? new Date(calcSun.rise) : null);
        const ss = typeof apiSet === "number" ? new Date(apiSet * 1000) : (calcSun ? new Date(calcSun.set) : null);
        if (sr && ss) {
          document.getElementById("sunriseVal").textContent = fmtTime(sr.getTime(), state.tz);
          document.getElementById("sunsetVal").textContent = fmtTime(ss.getTime(), state.tz);
          const durMins = Math.round((ss - sr) / 60000);
          const nowMs = Date.now();
          const sunDot = document.getElementById("sunDot");
          const nightMoon = document.getElementById("nightMoonText");

          if (nowMs >= sr.getTime() && nowMs <= ss.getTime()) {
            document.getElementById("daylightDurText").textContent = `${Math.floor(durMins / 60)}s ${durMins % 60}dk`;
            const progress = (nowMs - sr.getTime()) / (ss.getTime() - sr.getTime());
            const sx = 12 + progress * 72;
            const sy = 44 - Math.sin(progress * Math.PI) * 28;
            sunDot.style.display = "block";
            nightMoon.style.display = "none";
            sunDot.setAttribute("cx", sx.toFixed(1));
            sunDot.setAttribute("cy", sy.toFixed(1));
          } else {
            document.getElementById("daylightDurText").textContent = `Gece • Gün ${Math.floor(durMins / 60)}s ${durMins % 60}dk`;
            sunDot.style.display = "none";
            nightMoon.style.display = "block";
          }
        }

        // Çiy Noktası, 0°C İzotermi & Kar Örtüsü Kadranı
        document.getElementById("humidityBadge").textContent = `Nem %${humidVal}`;
        document.getElementById("dewPointBig").textContent = `${dewVal}°`;
        const spreadDew = +(effectiveTemp - dewVal).toFixed(1);
        document.getElementById("freezingLevelDesc").textContent = currentFreezingM == null ? "0°C İzotermi: veri yok" : `0°C İzotermi: ${currentFreezingM} m (Rakım ${freezingDiffM >= 0 ? "+" : ""}${freezingDiffM} m)`;
        document.getElementById("frostRiskDesc").textContent = rainOnSnowRisk
          ? `Model kar örtüsü ~${snowDepthCm} cm (doğrulanmadı) • erime riski`
          : strongSnowPhase
          ? "Kar / sulu kar sınırı nokta rakımında!"
          : effectiveTemp <= 0 ? "Donma eşiği altında • Buzlanma aktif"
          : spreadDew <= 2 ? `Çiy farkı ${spreadDew}°C • Sis/yoğuşma riski`
          : `Çiy farkı ${spreadDew}°C${snowDepthCm > 0 ? ` • Kar ${snowDepthCm} cm` : isRain(heroKod) ? " • Islak yüzey" : " • Kuru yüzey"}`;
        document.getElementById("frostEmoji").textContent = rainOnSnowRisk ? "🌊" : (effectiveTemp <= 0 || strongSnowPhase) ? "🧊" : spreadDew <= 2 ? "🌫️" : "💧";

        // Konsensüs & Modeller
        document.getElementById("consensusScoreLine").textContent = yedekMi ? "Uyum Skoru —" : `Uyum Skoru %${score}`;
        document.getElementById("agreementBar").style.width = yedekMi ? "0%" : `${score}%`;
        document.getElementById("reliableSummaryText").textContent =
          yedekMi ? "Yedek kaynakta tek tahmin var; model karşılaştırması yapılamıyor." : `Modeller arası anlık fark ${tempSpread}°C, 24s yağış farkı ${precSpread} mm, zirve zaman kayması ${phaseSpreadHours} saat.` + (payKaynak ? ` Karma payları Türkiye'deki ${payKaynak.istasyonSayisi} havalimanının ölçümüyle seçildi (${fmtTarih(payKaynak.olusturma)}).` : "");

        document.getElementById("modelsGrid").innerHTML = (yedekMi ? [{ ...best, name: "MET Norway", tag: "yedek kaynak" }] : models).map(m => `
          <div class="model-row ${m.cons ? "consensus-row" : ""}">
            <div class="m-ident"><span class="m-dot" style="background:${m.color};"></span><span>${m.name}</span><span class="m-tag">${m.tag}</span></div>
            <div class="m-temp-cell">${m.temp}°C</div>
            <div class="m-cond-cell">${getWmoText(m.code)} · ${m.min24}°/${m.max24}°</div>
            <div class="m-rain-cell">💧 ${m.prec24} mm${m.prob24 == null ? "" : ` (%${m.prob24})`}</div>
            <div class="m-meta-cell">💨 <b>${m.wind}</b> km/sa · ${m.pressMsl} hPa</div>
          </div>
        `).join("");

        const days = res.daily.time || [];
        const mins = gunlukMin.map(v => v + lapseL);
        const maxs = gunlukMax.map(v => v + lapseL);
        const codes = res.daily.weather_code_best_match || res.daily.weather_code;
        const dProbs = res.daily.precipitation_probability_max_best_match || res.daily.precipitation_probability_max;
        // Doğruluk öncelikli: yalnızca güvenilir ilk 3 gün gösterilir (özellikle kış aylarında 4. gün sonrası tahminler kaymaya açık)
        const SHOWN_DAYS = Math.min(3, days.length);
        const gMin = Math.min(...mins.slice(0, SHOWN_DAYS)), gMax = Math.max(...maxs.slice(0, SHOWN_DAYS)), span = Math.max(1, gMax - gMin);
        document.getElementById("dailyList").innerHTML = days.slice(0, SHOWN_DAYS).map((d, i) => {
          const lbl = i === 0 ? "Bugün" : fmtDay(d, state.tz);
          const left = Math.round(((mins[i] - gMin) / span) * 100);
          const w = Math.max(10, Math.round(((maxs[i] - mins[i]) / span) * 100));
          return `<div class="daily-row">
            <div><b>${lbl}</b></div>
            <div style="color:#cbd5e1;">${getWmoText(codes[i])}</div>
            <div style="color:#38bdf8;">💧 ${dProbs && dProbs[i] != null ? `%${dProbs[i]}` : `${+Number((res.daily.precipitation_sum_best_match || res.daily.precipitation_sum || [])[i] ?? 0).toFixed(1)} mm`}</div>
            <div class="daily-temps"><span>${Math.round(mins[i])}°</span><div class="temp-bar-wrap"><div class="temp-bar-fill" style="left:${left}%;width:${w}%;"></div></div><b>${Math.round(maxs[i])}°</b></div>
          </div>`;
        }).join("") + `<div class="daily-note">Yalnızca 1–3 günlük tahminler gösterilir. Daha uzun vade kış aylarında güvenilir olmadığı için gizlidir; olası yağış günleri "Yağış ne zaman geliyor?" kartındadır.</div>`;

        if (scanRes) {
          const sArr = Array.isArray(scanRes) ? scanRes : [scanRes];
          document.getElementById("scanGrid").innerHTML = pts.map((pt, i) => {
            const d = sArr[i] || sArr[0];
            return `<div class="scan-item ${pt.center ? "center" : ""}">
              <div style="font-size:0.7rem;color:var(--text-muted);font-weight:700;">${pt.dir}</div>
              <div style="font-size:1.1rem;font-weight:800;margin:2px 0;">${Number(d.current.temperature_2m).toFixed(1)}°</div>
              <div style="font-size:0.72rem;color:#cbd5e1;">${getWmoText(d.current.weather_code)}</div>
            </div>`;
          }).join("");
        } else {
          document.getElementById("scanGrid").innerHTML = `<div class="daily-note">Çevre verisi şu an alınamadı.</div>`;
        }
      } catch (err) {
        if (err && err.name === "AbortError") return;
        document.getElementById("locationMeta").textContent = `${lat.toFixed(2)}°K, ${lon.toFixed(2)}°D · bağlantı bekleniyor`;
        document.getElementById("netErrorText").textContent = /HTTP 429/.test((err && err.message) || "")
          ? "⚠️ Veri kaynağının (Open-Meteo) ücretsiz kullanım sınırına ulaşıldı. Bir süre sonra otomatik yeniden denenecek."
          : `⚠️ Hava verileri alınamadı. İnternet bağlantısını kontrol edip tekrar deneyin. (${(err && err.message) || "bilinmeyen hata"})`;
        errBanner.classList.add("show");
      }
    }

    // En yakın istasyon: son ölçüm ve geçmiş isabet
    function renderIstasyon(ist, acik) {
      const el = document.getElementById("istasyonKutu");
      el.classList.toggle("show", !!ist);
      if (!ist) return;
      const s = ist.istasyon, o = ist.olcum, d = v => v.toFixed(1).replace(".", ",") + "°";
      const taze = o && Date.now() / 1000 - o.ts < 2 * 3600;
      let html = `<div class="ist-bas">🎯 ${escHtml(s.ad)} istasyonu <span>${s.km < 1 ? "yanı başında" : Math.round(s.km) + " km uzakta"}</span></div>`;
      if (taze) html += `<div class="ist-satir">Son ölçüm (${fmtTime(o.ts * 1000, state.tz)}): <b>${String(o.t).replace(".", ",")}°</b> • ilk saatlerin tahmini buna göre düzeltilir</div>`;
      if (ist.sinama) {
        const h = ist.sinama.hata, enk = Math.max(h.ogr, h.karma, h.ecmwf_ifs025, h.icon_seamless, h.gfs_seamless);
        const satir = [["Gökyüzü", acik ? h.ogr : h.karma, 1], ["ECMWF", h.ecmwf_ifs025], ["ICON", h.icon_seamless], ["GFS", h.gfs_seamless]];
        html += `<div class="ist-satir">Bir gün önceden sıcaklık tahmininin ortalama hatası (son ${ist.sinama.gun} gün, ${ist.sinama.n} ölçüm). Kısa çubuk daha iyi.</div>`;
        html += satir.map(([ad, v, biz]) => `<div class="ist-cubuk ${biz ? "biz" : ""}"><span>${ad}</span><i><u style="width:${Math.round(v / enk * 100)}%"></u></i><b>${d(v)}</b></div>`).join("");
        html += `<div class="ist-satir ist-kucuk">${acik ? `İstasyondan öğrenme açık; kapalıyken hata ${d(h.karma)} olurdu.` : "Burada öğrenme sabit harmandan iyi çıkmadı, kullanılmıyor."}</div>`;
      }
      el.innerHTML = html;
    }

    document.getElementById("retryWeatherBtn").addEventListener("click", () => loadAllWeatherData(false));

    // Çoklu Model Spaghetti Eğrisi Çizici
    function buildSmoothPath(coords) {
      if (!coords.length) return "";
      let d = `M ${coords[0].x} ${coords[0].y}`;
      for (let i = 0; i < coords.length - 1; i++) {
        const xc = (coords[i].x + coords[i + 1].x) / 2;
        const yc = (coords[i].y + coords[i + 1].y) / 2;
        d += ` Q ${coords[i].x} ${coords[i].y}, ${xc} ${yc}`;
      }
      const last = coords[coords.length - 1];
      d += ` T ${last.x} ${last.y}`;
      return d;
    }

    function renderTempCurve(hourly, startIdx, opts = {}) {
      const L = Number(opts.lapse || 0);
      const times = hourly.time || [];
      const bestArr = hourly.temperature_2m_best_match || hourly.temperature_2m || [];
      const probs = hourly.precipitation_probability_best_match || hourly.precipitation_probability || [];

      const pts = [];
      for (let k = 0; k < 12; k++) {
        const idx = Math.min(times.length - 1, startIdx + k * 2);
        pts.push({ idx, hour: fmtTime(times[idx] * 1000, state.tz), temp: Number(bestArr[idx]) + L, prob: probs[idx] ?? 0 });
      }

      // Topluluk üyeleri: her üye için 12 örnek nokta (aynı saat aralığı)
      const members = (opts.members || [])
        .map(arr => pts.map(p => arr[p.idx] + L))
        .filter(series => series.every(v => Number.isFinite(v)));
      const allVals = [...pts.map(p => p.temp), ...members.flat()];
      const minT = Math.min(...allVals);
      const maxT = Math.max(...allVals);
      const range = Math.max(1.5, maxT - minT);
      const stepX = 760 / 12;
      const toXY = vals => vals.map((v, i) => ({ x: +(stepX * i + stepX / 2).toFixed(1), y: +(64 - ((v - minT) / range) * 46).toFixed(1) }));

      const coordsBest = toXY(pts.map(p => p.temp));
      const dBest = buildSmoothPath(coordsBest);
      const lastBest = coordsBest[coordsBest.length - 1];
      const area = `${dBest} L ${lastBest.x} 80 L ${coordsBest[0].x} 80 Z`;
      const dots = coordsBest.map(c => `<circle cx="${c.x}" cy="${c.y}" r="3.4" fill="#38bdf8" stroke="#0b1628" stroke-width="1.5"/>`).join("");
      const memberPaths = members.map(series => `<path d="${buildSmoothPath(toXY(series))}" fill="none" stroke="#94a3b8" stroke-width="1" opacity="0.3"/>`).join("");

      document.getElementById("tempCurveSvg").innerHTML = `
        <defs>
          <linearGradient id="curveFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.26"/>
            <stop offset="100%" stop-color="#38bdf8" stop-opacity="0.0"/>
          </linearGradient>
        </defs>
        ${memberPaths}
        <path d="${area}" fill="url(#curveFill)"/>
        <path d="${dBest}" fill="none" stroke="#38bdf8" stroke-width="2.6" stroke-linecap="round"/>
        ${dots}
      `;
      // Yazılar SVG dışında: grafik yatayda esnediği için içeride bozulurlardı
      document.getElementById("curveLabels").innerHTML = pts.map(p => `<div><b>${Math.round(p.temp)}°</b>${escHtml(p.hour)}</div>`).join("");
    }

    // Radar Harita
    let map, radarLayers = [], radarFrames = [], satFrames = [], radarIdx = 0, radarTimer = null, radarHost = "";
    let ring15 = null, ring40 = null, pinMarker = null;

    function initRadar() {
      map = L.map("radarMap").setView([state.lat, state.lon], 8);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, className: "dark-osm-tiles", attribution: "&copy; OpenStreetMap katkıcıları" }).addTo(map);
      drawRings(state.lat, state.lon);

      map.on("click", e => {
        state.lat = +e.latlng.lat.toFixed(4);
        state.lon = +e.latlng.lng.toFixed(4);
        state.gpsAltitude = null;
        state.name = `${state.lat.toFixed(2)}°K, ${state.lon.toFixed(2)}°D`;
        loadAllWeatherData(true);
      });

      loadRadarFrames();
      setInterval(loadRadarFrames, 10 * 60 * 1000);
    }

    function loadRadarFrames() {
      fetchJsonWithTimeout("https://api.rainviewer.com/public/weather-maps.json", {}, 9000)
        .then(data => {
          radarHost = data.host;
          const past = ((data.radar && data.radar.past) || []).slice(-6).map(f => ({ ...f, kind: "past" }));
          const nowcast = ((data.radar && data.radar.nowcast) || []).slice(0, 3).map(f => ({ ...f, kind: "nowcast" }));
          radarFrames = [...past, ...nowcast];
          satFrames = ((data.satellite && data.satellite.infrared) || []).map(f => ({ ...f, kind: "sat" }));
          const liveIdx = Math.max(0, past.length - 1);
          if (state.radarMode === "satellite" && !satFrames.length) selectRadarMode();
          else showFrame(state.radarMode === "satellite" ? satFrames.length - 1 : liveIdx);
        })
        .catch(() => {
          document.getElementById("radarTimeBadge").textContent = "⚠️ Radar verisi şu an alınamıyor";
        });
    }

    function drawRings(lat, lon) {
      if (!map) return;
      [ring15, ring40, pinMarker].forEach(l => l && map.removeLayer(l));
      ring15 = L.circle([lat, lon], { radius: 15000, color: "#38bdf8", weight: 1.5, dashArray: "5,5", fillOpacity: 0.05 }).addTo(map);
      ring40 = L.circle([lat, lon], { radius: 40000, color: "#818cf8", weight: 1.4, dashArray: "6,6", fillOpacity: 0.02 }).addTo(map);
      pinMarker = L.circleMarker([lat, lon], { radius: 6, color: "#fff", weight: 2, fillColor: "#ef4444", fillOpacity: 1 }).addTo(map);
    }

    function updateRadarCenter(lat, lon) {
      if (!map) return;
      map.panTo([lat, lon]);
      drawRings(lat, lon);
    }

    function showFrame(idx) {
      const frames = state.radarMode === "satellite" && satFrames.length ? satFrames : radarFrames;
      if (!frames.length) return;
      radarIdx = (idx + frames.length) % frames.length;
      radarLayers.forEach(l => map.removeLayer(l));
      radarLayers = [];
      const f = frames[radarIdx];
      const l = L.tileLayer(`${radarHost}${f.path}/256/{z}/{x}/{y}/${state.radarMode === "satellite" ? "0/0_0" : "2/1_1"}.png`, { opacity: 0.65, attribution: "Radar: RainViewer", maxNativeZoom: 7, maxZoom: 18 });
      l.addTo(map);
      radarLayers.push(l);

      const timeStr = fmtTime(f.time * 1000, state.tz);
      const tag = f.kind === "nowcast" ? "Tahmin" : f.kind === "sat" ? "Uydu IR" : "Gözlem";
      document.getElementById("radarTimeBadge").textContent = `🕒 ${timeStr} • ${tag} (${radarIdx + 1}/${frames.length})`;
    }

    function selectRadarMode() {
      state.radarMode = "radar";
      document.getElementById("modeRadarBtn").classList.add("active");
      document.getElementById("modeSatBtn").classList.remove("active");
      const pastCount = radarFrames.filter(f => f.kind === "past").length;
      showFrame(Math.max(0, pastCount - 1));
    }
    document.getElementById("modeRadarBtn").addEventListener("click", selectRadarMode);
    document.getElementById("modeSatBtn").addEventListener("click", () => {
      if (!satFrames.length) {
        showToast("🛰️ Uydu görüntüsü yok", "RainViewer şu an uydu görüntüsü sunmuyor; yağış radarı gösterilmeye devam ediyor.", "Kaynak: RainViewer");
        return;
      }
      state.radarMode = "satellite";
      document.getElementById("modeSatBtn").classList.add("active");
      document.getElementById("modeRadarBtn").classList.remove("active");
      showFrame(satFrames.length - 1);
    });
    document.getElementById("radarPlayBtn").addEventListener("click", () => {
      const b = document.getElementById("radarPlayBtn");
      if (radarTimer) { clearInterval(radarTimer); radarTimer = null; b.textContent = "⏯ Oynat"; }
      else { b.textContent = "⏸ Durdur"; radarTimer = setInterval(() => showFrame(radarIdx + 1), 800); }
    });
    document.getElementById("returnCenterBtn").addEventListener("click", () => {
      if (state.homeLoc) {
        state.name = state.homeLoc.name;
        state.lat = state.homeLoc.lat;
        state.lon = state.homeLoc.lon;
        state.gpsAltitude = null; // kayıtlı yükseklik güvenilmez; yeni GPS doğruluğuyla yeniden alınır
        loadAllWeatherData(false);
      } else {
        acquireStableLocation(true);
      }
    });

    // Şehir Arama (Debounce + Dış Tıklama/ESC Kapanışı)
    const cityInput = document.getElementById("cityInput");
    const searchResults = document.getElementById("searchResults");
    let searchDebounce = null;

    cityInput.addEventListener("input", () => {
      clearTimeout(searchDebounce);
      const q = cityInput.value.trim();
      if (q.length < 2) { searchResults.style.display = "none"; return; }
      searchDebounce = setTimeout(async () => {
        try {
          const d = await fetchJsonWithTimeout(
            `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&language=tr&format=json`,
            {},
            6000
          );
          if (!d.results || !d.results.length) { searchResults.style.display = "none"; return; }
          searchResults.innerHTML = d.results.map(x => `<div data-lat="${Number(x.latitude)}" data-lon="${Number(x.longitude)}" data-name="${escHtml(x.name)}">${escHtml(x.name)} <span style="color:var(--text-muted);">${escHtml(x.admin1 || "")}</span></div>`).join("");
          searchResults.style.display = "block";
        } catch (_) {
          searchResults.style.display = "none";
        }
      }, 260);
    });

    searchResults.addEventListener("click", e => {
      const el = e.target.closest("[data-lat]");
      if (!el) return;
      state.lat = +el.dataset.lat; state.lon = +el.dataset.lon; state.name = el.dataset.name;
      state.gpsAltitude = null;
      searchResults.style.display = "none"; cityInput.value = "";
      loadAllWeatherData();
    });

    document.addEventListener("click", e => {
      if (!e.target.closest("#searchBox")) {
        searchResults.style.display = "none";
      }
    });
    document.addEventListener("keydown", e => {
      if (e.key === "Escape") searchResults.style.display = "none";
    });

    document.getElementById("gpsBtn").addEventListener("click", () => {
      acquireStableLocation(true);
    });

    document.getElementById("shuffleAdviceBtn").addEventListener("click", () => {
      if (window._applyCurrentAdvice) window._applyCurrentAdvice();
    });

    // Hava temasına göre efekt katmanı (kar, yağmur, yıldız). Kendi animasyonlarımız.
    function applyTheme(key) {
      const tema = TEMALAR[key] || TEMALAR.cloudy;
      document.body.dataset.theme = key;
      document.getElementById("heroScene").innerHTML = sahneSvg(key);
      if (state.fxKey === key) return;
      state.fxKey = key;
      const fx = document.getElementById("weatherFx");
      fx.innerHTML = "";
      const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (!tema.fx || reduce) return;
      const rnd = (a, b) => a + Math.random() * (b - a);
      const count = tema.fx === "snow" ? 60 : tema.fx === "rain" ? 80 : 45;
      for (let i = 0; i < count; i++) {
        const el = document.createElement("span");
        el.style.left = rnd(0, 100) + "%";
        el.style.animationDelay = rnd(-20, 0) + "s";
        if (tema.fx === "snow") {
          el.className = "flake";
          el.style.fontSize = rnd(8, 16) + "px";
          el.style.animationDuration = rnd(9, 18) + "s";
          el.textContent = "•";
        } else if (tema.fx === "rain") {
          el.className = "drop";
          el.style.animationDuration = rnd(0.7, 1.3) + "s";
        } else {
          el.className = "star";
          el.style.top = rnd(0, 60) + "%";
          el.style.animationDuration = rnd(2, 5) + "s";
        }
        fx.appendChild(el);
      }
    }

    const canvas = document.getElementById("skyCanvas"), ctx = canvas.getContext("2d");
    let ptsBg = [];
    function resize() {
      canvas.width = window.innerWidth; canvas.height = window.innerHeight;
      ptsBg = Array.from({ length: 45 }, () => ({ x: Math.random() * canvas.width, y: Math.random() * canvas.height, r: Math.random() * 1.8 + 0.6, vy: Math.random() * 0.4 + 0.1 }));
    }
    let lastDrawTs = 0;
    function loop(ts = 0) {
      if (ts - lastDrawTs < 33) { requestAnimationFrame(loop); return; }
      lastDrawTs = ts;
      const g = ctx.createLinearGradient(0, 0, 0, canvas.height);
      const tema = TEMALAR[state.themeKey] || TEMALAR.cloudy;
      g.addColorStop(0, tema.top);
      g.addColorStop(1, tema.bottom);
      ctx.fillStyle = g; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "rgba(226,232,240,0.35)";
      ptsBg.forEach(p => { ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill(); p.y += p.vy; if (p.y > canvas.height) p.y = 0; });
      requestAnimationFrame(loop);
    }

    window.addEventListener("resize", resize);
    resize();
    loop();
    initRadar();
    loadAllWeatherData(false);

    // Ekrandaki tahmin bayatlamasın: açıkken 15 dakikada bir, uygulamaya dönünce de 10 dakikadan eskiyse yenile
    const tazele = dk => {
      if (document.hidden || isLocating) return;
      // Başarısız denemeden sonra en az 5 dakika bekle (veri kaynağının kotasını tüketmemek için)
      if (!state.lastLoadOk && Date.now() - (state.lastTryAt || 0) < 5 * 60000) return;
      if (Date.now() - (state.lastLoadAt || 0) >= dk * 60000) loadAllWeatherData(false);
    };
    setInterval(() => tazele(15), 60 * 1000);
    document.addEventListener("visibilitychange", () => tazele(10));
    window.addEventListener("online", () => { if (!state.lastLoadOk) loadAllWeatherData(false); });

    if (navigator.permissions && navigator.permissions.query) {
      navigator.permissions.query({ name: "geolocation" }).then(perm => {
        if (perm.state === "granted") acquireStableLocation(false);
      }).catch(() => {});
    }
  