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
    sunnyCold: [
      "Be ya, güneş güzel yüzünü göstermiş ama ayaz hâlâ cebinde; montu al, güneşin tadını çıkar kızanım!",
      "Mari pırıl pırıl güneş var ama hava serin; üstüne kalın bir şey çek, dışarıda güneşin keyfini sür!",
      "Güneş ışığı mis gibi be ya, soğuğu biraz kırıyor; katmanlı giyin, keyfini kaçırma kızanım!",
      "Açık havada güneş var be ya ama ayaz yokluyor; montunu giy, güneşli havanın tadını çıkar!"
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
    sunnyCold: [
      "Gadasını aldığım, güneş dışarıyı güzel aydınlatmış ama ayaz hâlâ yokluyor; kalın giyin, güneşin keyfini sür!",
      "Nörüyon, güneş yüzünü göstermiş ama hava soğuk; montu çek, güneşli havanın tadını çıkar gadası!",
      "Güneş var gadasını aldığım, soğuğu biraz yumuşatıyor; sıkı giyin, dışarıda keyfine bak!",
      "Açık havada güneş parlıyor ama ayaz cepte; katmanlı giyin, güneşin tadını kaçırma gadası!"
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
      "Nörüyon, asfalt bile terliyor; açık renk kıyafet giy, öğle sıcağında güneşin altında kalma!",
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
      "Hele bak, kar yağışı başlamış; kıtlama çayını demle, dışarı çıkacaksan botları sıkı bağla!"
    ],
    sunnyCold: [
      "Dadaş, güneş yüzünü göstermiş ama soğuk hâlâ ensede; sıkı giyin, güneşli havanın tadını çıkar!",
      "Hele bak, dışarıda güneş parlıyor ama ayaz yokluyor; kalın montu çek, güneşin keyfini sür dadaş!"
    ],
    cold: [
      "Dadaş, ayaz keskin; kalın giyin, akşam buzlanmasına dikkat et!",
      "Hele bak, soğuk iyice bastırmış; sıkı sarın, üşütme dadaş!"
    ],
    wind: [
      "Dadaş, rüzgar sert esiyor; açık alanda tedbirli ol, şapkana sahip çık!"
    ],
    rain: [
      "Dadaş, yağmur geliyor; ıslanmamak için tedbirini al da öyle çık!"
    ],
    hot: [
      "Dadaş, güneş bugün epey sıcak; bol su iç, gölgeyi kolla!"
    ],
    mild: [
      "Dadaş, hava tam ayarında; dışarı çıkıp temiz havanın tadını çıkar!"
    ]
  }
];
