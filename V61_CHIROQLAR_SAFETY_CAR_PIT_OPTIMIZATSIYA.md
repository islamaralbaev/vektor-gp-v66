# Vektor GP v61 — 2026 xavfsizlik chiroqlari, Safety car 2.0, uzun pit-yo'lak, telemetriya, HUD, optimizatsiya

Versiya: **2.6-v61**, versionCode **17**. APK avvalgi kalit bilan imzolangan (v2 + v3), v60 ustidan o'rnatiladi.

## 1. F1 2026 xavfsizlik chiroqlari
- **Orqada 3 ta qizil LED.** O'rtadagisi RIS (avvalgi `rain_light`): shakli o'zgarmagan, faqat yorqinroq. Qolgan ikkitasi orqa qanot endplate'laridagi tik LED lar.
- **Ustuvorlik tartibi:** xavfsizlik → nam shina → MGU-K → o'chiq.
- **Vaqtlar (docx bo'yicha):**
  - xavfsizlik 250/250 ms;
  - nam shina 125/125 ms;
  - bitta impuls 150 ms yoniq / 1350 ms o'chiq;
  - qo'sh impuls 150-150-150-1050 ms;
  - tez 125/125 ms.
- **Ko'zgulardagi sariq LED lar** faqat old va yon tomondan ko'rinadi. Ular quyidagi hollarda yonadi:
  - 20 km/soatdan sekin aylanib ketganda (spin);
  - xavfli joyda to'xtaganda;
  - dvigatel o'chganda;
  - startda neytralda turganda.
  
  1-uzatmada va pitda o'chiq.
- **Tormoz LED larni hech qachon yoqmaydi.** Tunda faqat halo kattaroq bo'ladi.
- **Sinxronlik:** hammasi bitta toza `carLights(i, simTime)` funksiyasidan simulyatsiya soati bo'yicha hisoblanadi. Shuning uchun LAN o'yinda miltillash fazasi hamma qurilmada bir xil.
- **Halo:** bitta `InstancedMesh`, ya'ni barcha mashinalar uchun jami +1 draw call. NightCarLights'ning oq dog'i olib tashlandi.
- **Test:** `npm run test:lights` — 24 ta OK.
- **Skrinshotlar:** `docs/v61/lazurit-wet-led-*.png`, `oydin-tun-led-*.png`.

## 2. Safety car 2.0
- **Tashqi ko'rinish:**
  - manbadagi haqiqiy yashil rang (#00543a), laym chiziq, oq "SAFETY CAR" yozuvi;
  - LOD0 da soddalashtirilgan salon va shaffof oyna;
  - g'ildiraklar qayta yig'ildi (tormoz disklari g'ildirak bilan aylanadi);
  - tezlikda g'ildirak blur diski chiqadi.
- **Model hajmi:** LOD0 50 553 uchburchak, 313 KB (cheklov ≤ 55k / ≤ 2 MB). Uchala LOD jami 464 KB.
- **Chiroqlar:**
  - tepa panelning chetdagi chiroqlari doim yonadi, o'rtadagisi 2 Hz da miltillaydi;
  - aylanasi orqada qolgan mashinalar o'tkazib yuborilayotganda yashil yonadi;
  - in-lap'da va pitda kutganda o'chiq;
  - oldinda wig-wag faralar;
  - orqada qizil chiroqlar o'rtadan chetga qarab yonadi (sweep);
  - tormozda STOP chiroqlari, tunda tungi chiroqlar.
- **Harakat:**
  - 535 ot kuchi, 8 uzatma; to'g'ri yo'lda 6-uzatmadan yuqoriga chiqmaydi;
  - hodisa joyidan 500 m oldin sekinlashadi va undan ~80 km/soat bilan o'tadi (testda 82 km/soat).
- **Joyi:**
  - doim pit-yo'lakda, oxirgi garajdan 50 m keyin turadi;
  - pit chiqishi orqali trassaga chiqadi, trassada birdan paydo bo'lmaydi;
  - restartdan keyin yana o'z joyiga qaytadi.
- **To'qnashuv:** SC kinematik jism. Unga **har qanday tegish** (sekin bo'lsa ham, pitda yoki garajda ham) o'yinchi uchun ham, AI uchun ham diskvalifikatsiya. Xabar: "#N — DSQ: Safety car bilan to'qnashuv". Natijalar jadvalida DNF o'rniga DSQ yoziladi.
- **Kuzatuv rejimida SC kameralari:** Ortdan, Ortdan (uzoq), TV, Tomdan, Ichidan, Bamperdan.
- **Ovoz:** sizning Zandvoort 2021 onboard yozuvingizdan olindi. `scripts/build-sc-audio.py` uni 5 ta halqa va uzatma almashish ovoziga ajratdi (70 KB).
  - Aylanish tezligi (rpm) bo'yicha halqalar orasida silliq o'tadi; balandlik (pitch) va Doppler effekti bor.
  - Salon ichida ovoz bo'g'iq eshitiladi.
  - Halqa ulanish joylarida "sakrash" yo'q (test bilan tekshirildi).
- **Low grafika:** SC oddiy quti model, ~13 draw call (cheklov ≤ 20).
- **Skrinshotlar:** `docs/v61/lazurit-sc-*.png` (kunduz), `lazurit-tun-sc-*.png` (tun).

## 3. Telemetriya JSON (test rejimi)
Erkin amaliyotda 1-aylanadan keyin pauza menyusida "TEST Telemetriya" bo'limi paydo bo'ladi, unda "TEST: shu aylana JSON ini yuklab olish" tugmasi bor.

- **JSON tarkibi:**
  - har 2 m da yozuv: s, x, z, tezlik, gaz, tormoz, rul, uzatma, rpm, ERS, aero, shina;
  - `brakePoints`: tormoz nuqtalari, burilish nomi bilan.
- **Qayerga saqlanadi:**
  - brauzerda — oddiy yuklab olish;
  - Android'da — `Downloads/VektorGP` papkasiga saqlanadi, keyin "Ulashish" oynasi ochiladi.
- **Test:** 2238 yozuv va 23 tormoz nuqtasi — OK.

## 4. Pit-yo'lak
- **Uzaytirish:** kirish va chiqishda +250 m gacha. Ichki tomondagi juda tor burilishga (r < 45 m) yetganda uzaytirish to'xtaydi, chunki u yerda yo'lak trassadan ham tor bo'lib qoladi.
- **Alp Halqasi:** kirish oxirgi burilishdan oldin, chiqish T1 dan keyin, haqiqiy joylarida.
- **Tezlik chizig'i va garajlar** avvalgi joyida qoldi.

| Trassa | Yo'lak | Kirish uzaytmasi | Chiqish uzaytmasi | Kirish (start chizig'idan oldin) |
|---|---|---|---|---|
| Port Lazurit | 796 m | +164 m | +292 m | 324 m |
| Chimgan | 870 m | +240 m | +290 m | 400 m |
| Greenwood | 748 m | +116 m | +292 m | 266 m |
| Shamolgoh | 874 m | +242 m | +292 m | 402 m |
| Neon Bay | 874 m | +242 m | +292 m | 402 m |
| Oydin ko'rfaz 2026 | 606 m | +38 m | +228 m | 188 m |
| Chorsu | 874 m | +242 m | +292 m | 392 m |
| Chorsu v2 | 884 m | +242 m | +292 m | 407 m |
| Alp Halqasi | 1010 m | +270 m | +380 m | 440 m |

Lazurit, Greenwood va Oydin ko'rfazda kirish to'liq 250 m ga yetmadi: kirishdan oldinroqda ichki tomonda tor burilish bor.

**AI uchun o'zgarishlar:**
- yo'lak egriligi bo'yicha tezlik cheklovi qo'shildi; burilishga oldindan, ≤ 0,7 g bilan tormozlaydi;
- garajgacha bo'lgan tormoz egri chizig'i endi butun yo'lak bo'ylab amal qiladi.

**`test:v61 pit` natijalari (9 trassa):**
- yo'lakdagi eng katta sekinlashish 0,58–1,17 g (cheklov ≤ 1,2 g);
- tezlik chizig'ida 69–80 km/soat (limit 80);
- chiqishda to'qnashuv 0.

**Testlardagi o'zgarishlar:**
- Sekinlashish endi 0,2 soniya bo'yicha o'rtacha hisoblanadi, chunki bitta 1/60 s qadamda shina tebranishi "shovqin" beradi.
- `pit-time-test` uzun yo'laklarni qabul qiladi.

Skrinshotlar: `docs/v61/uzun-pit-*-pit-kirish.png` / `-pit-chiqish.png` (Lazurit, Chimgan, Oydin ko'rfaz, Alp).

## 5. Chiqib ketgan mashinalar, ovoz, kameralar
- Chiqib ketgan mashina 40 soniyadan keyin trassadan va fizikadan olib tashlanadi (o'yinchiniki ham).
- Kuzatuv rejimida yoki poygadan chiqqaningizda o'z mashinangiz butunlay jim bo'ladi: dvigatel, shinalar, shamol, zarba ovozlari o'chadi.
- Kuzatuv rejimida 6 ta kameraning hammasi ishlaydi, ular kuzatilayotgan mashinaning o'ziga ulanadi.
- **"Rear wing kamerasi":** buni "Ortdan" kamerasi deb tushundim — devor yonida u mashinaga yaqinlashib, mashina tagiga kirib ketardi. Endi kamera mashinadan kamida 0,35 m uzoqda turadi va devor yaqinida yuqoriga ko'tariladi. Agar boshqa kamerani nazarda tutgan bo'lsangiz, ayting.

## 6. HUD
- Chapdagi tablo ixcham: lider, sizdan oldingi 2 ta, siz va orqangizdagi 1 ta (oraliqda "⋯").
- Istalgan mashina start chizig'idan o'tganda to'liq tartib 3 soniya ko'rinadi.
- O'ngdagi oldingi/orqadagi oraliq oynasi olib tashlandi.
- Skrinshotlar: `lazurit-sc-03-hud-ixcham-tablo.png`, `lazurit-sc-04-hud-chiziqdan-otganda-toliq-tablo-3s.png`.

## 7. Optimizatsiya — umumiy qotish
Swiftshader'da (GPU siz) o'lchandi: CPU vaqti, 20 mashina, Medium.

**Topilgan sabab:** three.js har kadrda sahnadagi *har bir* obyektning matritsasini qayta hisoblaydi, ko'rinmaydiganlarini ham. 20 mashinaning har biri uchun 3 ta LOD nusxasi bor (~240 tugun). Natijada ko'rinmaydigan nusxalar uchun ham har kadrda ~4 700 ta hisob ketardi.

**Qilingan tuzatishlar:**
- Yashirin LOD (va uzoqdagi butun-mashina versiyasi orqasidagi qismlar) endi matritsa yangilanishini o'tkazib yuboradi. Ko'ringan zahoti o'sha kadrning o'zida yangilanadi. Bu `src/game/skipHidden.ts` da; mashinalar va SC ning LOD lariga qo'llandi.
- LED/halo kodi butun mashina daraxtini emas, faqat ildiz matritsasini yangilaydi.
- Brauzerda DSQ paytida xato berishi mumkin bo'lgan `process.env` debug qatori olib tashlandi.

| O'lchov (Lazurit, 20 mashina, Medium) | Oldin | Keyin |
|---|---|---|
| Kadrda matritsasi hisoblanadigan obyektlar | 5 122 | 2 285 |
| Sahna matritsalarini yangilash vaqti (shu server CPU) | 1,18 ms | 0,70 ms |
| Kadr CPU vaqti, median | 20,0 ms | 14,9 ms |
| Kadr CPU vaqti, 95-persentil (qotishlar) | 42,8 ms | 29,6 ms |
| Kadr CPU vaqti, 99-persentil | 61,3 ms | 50,2 ms |
| 25 ms dan uzun kadrlar (20 s ichida) | 33 | 7 |

Telefon CPU si bu serverdan taxminan 3 baravar sekin. Shuning uchun telefonda matritsa qismining o'zi ~3,5 ms dan ~2 ms ga tushadi.

**Ikkinchi sabab — xotira axlati (GC):**
- **O'lchov:** simulyatsiya bir qadamda ~220 KB ajratadi (`scripts/diag/allocprof.ts`).
- **Asosiy qismi:** ko'p chaqiriladigan funksiyalarda son qiymatlarining "qutilanishi" (boxing) — AI `plan`, `driveCar` (fizika). three.js ichidagi uniform yuborishda ham shunday ajratish bor.
- **Holat:** bu safar tuzatilmadi. O'lchash vositasi qo'shildi, `__perf.tot` endi shader, tekstura, React, GC hisoblarini yig'adi. Keyingi optimizatsiyada aynan shu (AI va fizikadagi ajratishlar) qilinishi kerak.

**Draw call lar:**
- Medium, startda 20 mashina — 206 ta.
- SC yaqindan (LOD0) — ~95–115, butun kadr bo'yicha.
- Low da SC ~13 ta (≤ 20).

## 8. Testlar
| Test | Natija |
|---|---|
| test:lights | 24 OK |
| test:v61: sc, dsq, clear, telem, audio, pit (9 trassa) | hammasi OK |
| rc-test: 8 trassa × sariq / VSC / SC | OK (neonbay sc qayta: OK) |
| test:pit, garagegeo, pitlog | OK |
| test:session, race, start, controls, v59, physics-v2, racing-audit | OK |
| test:sc-model, stands, terrain, track-upgrades, chorsu | OK |
| tsc | xatosiz |

`rc-test` dagi bitta o'zgarish: ikki mashina yonma-yon ketayotganda biri 1 m oldinga chiqsa, bu endi quvib o'tish hisoblanmaydi. O'tish mashina 2 m dan ko'p oldinda bo'lganda hisoblanadi. Shu sabab neonbay'da noto'g'ri FAIL chiqqan edi.

## 9. Mualliflar
- Bolid modeli: "NEW F1 CAR 2026 redesign" — Abu Saif, CC-BY-4.0.
- SC modeli: "2021 | Aston Martin Vantage F1 Safety Car" — kevin, CC-BY-4.0. O'zgartirishlar ro'yxati yangilandi.
- SC ovozi: "Zandvoort 2021 onboard yozuvi, huquq egasining ruxsati bilan". Bu o'yindagi **Mualliflar** oynasida va README'da yozilgan.
- O'yinda mashina faqat "Safety car" deb ataladi, brend belgilari yo'q.

## 10. Fayllar
- `VektorGP-v61.apk` — versionCode 17, 2.6-v61.
- `vektor-gp-v61.zip` — loyiha, ichida `ishga_tushirish.bat` bor.
