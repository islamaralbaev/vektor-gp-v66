# Vektor GP v58 — bayroqlar, VSC, Safety car, poyga uzunligi, Alp Halqasi, grafika optimizatsiyasi

Versiya: 2.3-v58 (versionCode 13), eski versiya ustidan o'rnatiladi (bir xil kalit).

## 1. Poyga nazorati: 3 bosqich (src/game/raceControl.ts)
Sozlamalar → Poyga → **Safety car: O'chiq / Real / Ko'p**. "O'chiq" — faqat sariq bayroqlar (hodisa joyida),
VSC va SC chiqmaydi. "Real" — trassa ehtimoli va poyga uzunligiga qarab. "Ko'p" — har bir jiddiy hodisada.

### 1.1 Sariq bayroq
* Trassa 200 m lik mini-sektorlarga bo'lingan. Hodisa: mashina 2 s dan ko'p turib qolgan (navbatda turish va
  pit hisobga olinmaydi), aylanib ketgan / teskari turgan, kuchli zarba (> 12), chiqib ketgan, texnik nosozlik.
* Hodisa sektori — **ikki sariq** (mashina trassada turibdi), oldingi sektor — bitta sariq.
* Ko'rinishi: HUD banneri ("SARIQ BAYROQ · Quvib o'tish taqiqlangan"), sektor qutilari sariq, minikartada sariq
  bo'lak, trassa bo'yidagi marshal chiroqlari (har 200 m, ikki sariqda tezroq miltillaydi), bayroq tugagach 8 s yashil.
* Qoida: sariq sektorda quvib o'tish taqiqlangan. O'yinchi o'tib ketsa — 12 s ichida o'rnini qaytarish kerak
  (banner sanab turadi), aks holda **+5 s jarima** (natijalar va jadvalda hisoblanadi). AI sariqda 10–15 % sekinlaydi
  va quvib o'tmaydi.

### 1.2 Virtual Safety Car (VSC)
* Mashina trassa chetida yoki xavfsiz joyda to'xtagan hodisada (Real: ehtimol bilan, Ko'p: har doim).
* Har bir mashina ~40 % sekinroq "delta" bilan yurishi kerak; banner deltani ko'rsatadi (+ yaxshi, − tez).
  Delta 5 s dan ko'p manfiy bo'lsa +5 s jarima. Quvib o'tish, OVERTAKE va faol aero yopiq.
* Pit-stop VSC da arzonroq (yo'qotish ~40 % kam) — AI eskirgan shinalar bilan shu payt kiradi.
* Tugashidan 12 s oldin "VSC TUGAYAPTI" banneri, keyin yashil.

### 1.3 Safety car
* Mashina trassada qolib ketgan yoki bir joyda bir nechta mashina to'xtagan hodisada.
* O'zimizning dizayndagi kumush mashina ("SAFETY CAR" yozuvi, tomida sariq/yashil chiroqlar), pit chiqishidan
  chiqadi (yaqin bo'lsa yetakchi o'tguncha kutadi), poygachilar orqasida navbat bo'lib (16 m oraliq) yig'iladi.
* Quvib o'tish taqiqlangan, SC ni o'tib ketish +5 s. Pit-stop arzonroq, AI strategiyasi shunga moslashgan.
* Aylana orqada qolgan mashinalar SC ni o'tib, peleton oxiriga qo'shiladi (unlap).
* "SC BU AYLANA PITGA KIRADI" — keyin yetakchi tezlikni belgilaydi, restart start chizig'ida, chiroqlar yashil.
* Radio ovozi: har holat o'zgarganda qisqa radio signal.
* Tarmoq o'yini: holatni xost hisoblaydi va 4 marta/s hammaga yuboradi (bayroqlar, SC o'rni, olib ketilgan
  mashinalar). Jarimalar har kim o'zida hisoblanadi.

### 1.4 Sinov: 9 trassa × 3 holat (scripts/physics/rc-test.ts)
Har trassada: sariq (2-aylanada majburiy aylanish), VSC (4-aylanada nosozlik, trassa chetida), SC (4-aylanada
nosozlik, trassada). Tekshiriladi: holatlar ketma-ketligi, AI deltasi, navbat yig'ilishi, restart, taqiqlangan
quvib o'tishlar (0 bo'lishi kerak), boshqa mashinalarning chiqib ketmasligi.

| Trassa | Sariq: ko'rindi | VSC: AI deltasi (eng kami) | SC: navbat yig'ildi | navbatdagi eng katta oraliq | VSC / SC paytida pit | Taqiqlangan o'tish | Boshqa chiqib ketgan |
|---|---|---|---|---|---|---|---|
| Lazurit | 113,5 s | +1,24 s | 109 s da | 79 m | 1 / 1 | 0 | 0 |
| Alp Halqasi | 225,3 s | +1,42 s | 77 s da | 79 m | 0 / 0 | 0 | 0 |
| Chimgan | 49,8 s | +1,4 s | 66 s da | 78 m | 0 / 0 | 0 | 0 |
| Greenwood | 84,3 s | +1,36 s | 41 s da | 77 m | 0 / 0 | 0 | 0 |
| Shamolgoh | 20,3 s | +1,4 s | 41 s da | 78 m | 0 / 1 | 0 | 0 |
| Neon Bay | 137,8 s | +1,37 s | 66 s da | 79 m | 2 / 2 | 0 | 0 |
| Oydin ko'rfaz — 2026 | 91,6 s | +1,38 s | 81 s da | 76 m | 1 / 1 | 0 | 0 |
| Chorsu | 27,7 s | +1,39 s | 45 s da | 75 m | 0 / 0 | 0 | 0 |
| Chorsu v2 | 54,7 s | +1,41 s | 47 s da | 80 m | 0 / 0 | 0 | 0 |

Natija: 9 trassa × 3 holat = 144 tekshiruv, **hammasi OK**. Har holatda ketma-ketlik to'g'ri:
sariq → yashil; yashil → VSC → VSC tugayapti → yashil; yashil → SC → SC pitga → yashil (restart).

Sinovda topilib tuzatilgan xatolar (barchasi AI / poyga nazoratida):
* Olib ketilgan mashinani AI "qayta trassaga qo'yish" funksiyasi joyiga qaytarardi — endi chiqqan mashina AI
  rejalashtirishidan butunlay chiqariladi.
* SC navbati garajdagi / trassadan uzoqdagi mashinani ham "oldingi mashina" deb olardi (navbat to'xtab qolardi).
* Tik qiyalikda (Alp Halqasi) navbatda to'xtagan AI orqaga dumalardi; tormozni >50 % ushlab turish vites
  qutisida orqaga yurishni yoqib yuborardi — endi AI to'xtab turganda 45 % tormoz bilan ushlaydi va hech qachon
  orqaga yurmaydi.
* Pitga kirayotgan AI navbatda to'xtab qolsa qayta yurib ketolmasdi (pit oldi tormozlash mantig'i).
* To'xtab qolgan mashina orqasida turgan AI uni aylanib o'tolmasdi (tezlik uchun mo'ljallangan "yo'lak bormi"
  tekshiruvi) — endi sekin yurib bo'sh tomondan o'tadi.
* Navbatdan 600 m dan uzoqdagi mashinalar biroz tezroq yetib oladi (qisqa trassada SC vaqti tugab qolmasin).

## 2. Poyga uzunligi (src/game/raceLength.ts)
Tezkor poyga paneli: **5 aylana · 10 aylana · 25 % · 50 % · 100 %**, ostida "N aylana · km".
100 % = 305 km. n = floor(305·f / L); agar n·L ≥ 304·f bo'lsa shu qoladi, aks holda n + 1.

| Trassa | Uzunlik | 5 | 10 | 25 % | 50 % | 100 % |
|---|---|---|---|---|---|---|
| Lazurit | 4,200 km | 21,0 km | 42,0 km | 19 aylana · 79,8 km | 37 · 155,4 | 73 · 306,6 |
| Alp Halqasi | 4,320 km | 21,6 | 43,2 | 18 · 77,8 | 36 · 155,5 | 71 · 306,7 |
| Chimgan | 5,103 km | 25,5 | 51,0 | 15 · 76,5 | 30 · 153,1 | 60 · 306,2 |
| Greenwood | 4,899 km | 24,5 | 49,0 | 16 · 78,4 | 32 · 156,8 | 63 · 308,7 |
| Shamolgoh | 4,476 km | 22,4 | 44,8 | 17 · 76,1 | 34 · 152,2 | 68 · 304,4 |
| Neon Bay | 4,999 km | 25,0 | 50,0 | 16 · 80,0 | 31 · 155,0 | 61 · 305,0 |
| Oydin ko'rfaz — 2026 | 4,836 km | 24,2 | 48,4 | 16 · 77,4 | 32 · 154,7 | 63 · 304,7 |
| Chorsu | 4,657 km | 23,3 | 46,6 | 17 · 79,2 | 33 · 153,7 | 66 · 307,4 |
| Chorsu v2 | 5,521 km | 27,6 | 55,2 | 14 · 77,3 | 28 · 154,6 | 56 · 309,2 |
| Oydin ko'rfaz — 2016 (model) | 5,049 km | 25,2 | 50,5 | 16 · 80,8 | 31 · 156,5 | 61 · 308,0 |

Hammasi qoidaga mos: masalan Lazurit 100 %: 72 aylana 302,4 km < 304 → 73 aylana.

Uzoq poygalar:
* Shina: 25 % (~77 km, sprint masofasi) — bir to'plam yetadi (0 pit, haqiqiy sprintdagi kabi); 50 % va 100 % —
  har bir AI kamida bir marta to'xtaydi (ikki xil kompaund, Gran-pri kabi), birinchi to'plam masofaning yarmiga
  tanlanadi, to'xtash oynasi 35–60 %; shina 76–82 % gacha ishlatiladi.
* Yoqilg'i: o'yinchi masofa + 2 aylana (eng ko'pi 110 kg), AI masofa + 1 aylana.
* SC ehtimoli uzunlikka qarab: rejalashtirilgan nosozlik ehtimoli × (0,25 + 0,75 · km/305).
* Pauza → "Menyuga qaytish" poygani saqlaydi (har 30 s avtomatik ham), bosh menyuda "▶ Poygani davom ettirish"
  kartasi (trassa, aylana, o'rin; × — o'chirish). Saqlanadi: barcha mashinalar o'rni, tezligi, vaqtlari,
  shinalar, yoqilg'i, shikast, pit-stoplar, jarimalar, olib ketilgan mashinalar, ob-havo.
* Natijalar oynasida masofa km bilan.

To'liq simulyatsiya (9 AI, Real shina va SC, scripts/physics/length-test.ts):

| Sinov | Natija |
|---|---|
| 25 %, 9 trassa | hamma marraga yetdi, chiqib ketgan 0, pit-stoplar 0 (hammasida), 19–31 daqiqa poyga |
| 50 %, Lazurit | 37 aylana, 155,4 km, 52,7 daq; pit-stoplar 1,1,1,1,1,1,1,1,1 |
| 50 %, Alp Halqasi | 36 aylana, 155,5 km, 48,6 daq; pit-stoplar 1 (hammasi) |
| 100 %, Lazurit | 73 aylana, 306,6 km, 105 daq; pit-stoplar 2–3; xotira +29 MB; 0,8 ms / tik |
| 100 %, Alp Halqasi | 71 aylana, 306,7 km, 96,5 daq; pit-stoplar 1–2; xotira +51 MB |
| Saqlash → davom ettirish (Lazurit, 10 aylana, 4-aylanada) | tartib va aylanalar bir xil, poyga marragacha |

(Oldin 100 % Lazuritda AI 2–4 marta to'xtardi — shina 72 % da almashtirilardi; endi 76–82 %.)

## 3. Yangi trassa: Alp Halqasi
* Geometriya: siz yuborgan `shpilberg_track.json` (TUM racetrack-database, LGPL-3.0) — markaziy chiziq har 2 m,
  chap/o'ng kenglik. Fayl o'zgarishsiz `data-sources/shpilberg_track.json` da, litsenziya va o'zgartirishlar
  `data-sources/README.md` da. Mualliflar oynasida: "Track centre line and widths: TUM racetrack-database (LGPL-3.0)".
  Haqiqiy trassa nomi va logotiplari ishlatilmagan.
* Generator: `scripts/tracks/alp-from-json.py` → `src/data/tracks/alp_halqasi.ts` (markaz kenglik farqiga qarab
  surilgan, har 8 m nazorat nuqtasi; kenglik silliqlangan).
* Uzunlik 4 320 m (soat yo'nalishida), 10 burilish T1–T10 (cho'qqilar fayldagi s bilan mos), 4 faol aero zonasi
  (fayldagi straight_mode_zones). Balandlik taxminiy: start → T1 → T3 tik ko'tarilish (eng ko'pi 8,8 %),
  umumiy farq ~64 m, keyin o'rmon ichidan pastga.
* Tog' muhiti (kuz o'rmoni, tepaliklar), pit o'ngda, 12 tribuna (biri yo'lga tushgani uchun olib tashlandi),
  tungi poyga bor. AI darajalari kalibrlangan (oson +11,8 %, o'rta +7,9 %, qiyin +5,1 %, ekspert +3,8 % ideal
  aylanadan). Kartalar orasida 2-o'rinda (Lazuritdan keyin).
* Tekshiruvlar: test:terrain (yer asfaltdan baland emas), test:stands (tribunalar yo'lga kirmaydi), uzunlik jadvali,
  SC/VSC/sariq sinovlari, 50 % va 100 % poyga simulyatsiyasi.

## 4. Grafika optimizatsiyasi
O'lchov: Alp Halqasi, poyga starti, 20 mashina, O'rta grafika, 960×440, birinchi kadrlar (kamera pit yonida —
eng og'ir joy). Brauzer dasturiy GPU bilan — telefonda FPS boshqacha, lekin chizish chaqiruvlari va
uchburchaklar soni bir xil.

| | Oldin (v57) | Keyin (v58) |
|---|---|---|
| Butun kadr: chizish chaqiruvlari (Alp, start) | 1 023 – 1 156 | 428 – 710 |
| Butun kadr: uchburchaklar (Alp, start) | 1,41 – 1,45 mln | 0,77 – 0,86 mln |
| Lazurit, start, xuddi shu sharoit | — | 335 chaqiruv, 0,49 mln uchburchak |
| O'yinchi mashinasi (O'rta) | 256 chaqiruv · 213 ming uchb. | 76 · 137 ming |
| Yaqin AI (LOD1, eng yaqin 3 tasi) | 64 · 210 ming | 61 · 137 ming |
| Uzoq AI (LOD2) | 39 · 45 ming | 36 · 17 ming; 90 m dan uzoqda 30 · 15 ming |
| Garaj ichi (har bir garaj) | 12 chaqiruv | 2 (+ barcha garaj ekranlari uchun 2) |

(Kadrdagi raqamlar kamera qayerga qarashiga bog'liq — bir necha o'lchovning oralig'i berilgan. Mashina
boshiga raqamlar aniq.)

Nima qilindi:
1. **Shinaga tegmaslik uchun kesish** (carModel.ts): osma richaglari shina harakat zonasidan chiqarilishi uchun
   uchburchaklar 4 sm bo'laklarga kesilardi — yengil LOD larda ham. Natijada uzoq mashinaning bitta richagi
   ~15 000 uchburchak edi (butun uzoq mashinadan ko'p). Endi bo'lak uzunligi LOD ga qarab: 4 sm / 10 sm / 22 sm.
2. **Bir materialdagi bo'laklarni birlashtirish** (mergeStatic.ts): kesilgan (indekssiz) va oddiy (indeksli)
   bo'laklar alohida guruhlanib, har material ikki marta chizilardi — endi bitta.
3. **O'yinchi mashinasi** ham birlashtiriladi (avval ~250 alohida bo'lak): harakatlanadigan, sinadigan qismlar
   (g'ildiraklar, qanotlar, oynalar, rul, haydovchi) alohida qoladi, ko'rinish o'zgarmaydi.
4. **Uzoq mashina** 90 m dan uzoqda dubulg'a, g'ildirak ichidagi osma va qanot richaglarini chizmaydi.
5. **Garajlar**: har garajda 12 ta chizish (pol, 3 devor, 8 ekran) → 2 ta (pol, devorlar bitta); barcha
   garajlardagi ekranlar 2 ta umumiy obyektga birlashtirildi.
6. Kichik ekranlarda (balandlik < 760 px, kompyuter) shina vidjeti poyga jadvalini yopib qo'ymaydi — pastki o'ngga.
7. VSC/SC da banner va bir xil matnli ikkinchi xabar chiqardi — ikkinchisi olib tashlandi.

## 5. Sinovlar
| Sinov | Natija |
|---|---|
| rc-test (sariq / VSC / SC, 9 trassa) | 144/144 OK |
| length-test: jadval (10 trassa × 5 uzunlik) | OK |
| length-test: 25 % (9 trassa), 50 % (2), 100 % (2), saqlash/davom ettirish | OK |
| test:session | OK |
| test:race | OK |
| test:physics-v2 | OK |
| test:controls | OK |
| test:pit | OK (7 trassa) |
| test:start | OK (AI to'qnashuvlari 0) |
| test:racecraft (Lazurit, 20 mashina, 10 aylana) | 12 toza quvib o'tish, to'qnashuv 0, chiqib ketgan 0 |
| test:terrain, test:stands (Alp Halqasi bilan) | OK |
| ai:eval (barcha trassa × daraja) | o'zgarmadi: masalan Chorsu ekspert +3,5 %, o'rta +7,7 %; urilish 0, chiqib ketgan 0 |
| AI darajasi, Alp Halqasi | oson +11,8 %, o'rta +7,9 %, qiyin +5,1 %, ekspert +3,8 % |
| APK | 2.3-v58 (versionCode 13), imzo v2+v3 tekshirildi, eski kalit |

## 6. Skrinshotlar
`docs/v58/` papkasida:
1. `1-sariq-bayroq.png` — sariq bayroq banneri, sariq sektorlar, minikartada sariq bo'lak
2. `2-vsc.png`, `3-vsc-tugayapti.png` — VSC va uning tugashi (delta, sariq minikarta)
3. `4-sc-chiqdi.png` … `8-sc-pitda-restart-oldidan.png` — SC chiqishi, SC mashinasi, navbat, "bu aylana pitga",
   restart oldidan
4. `9-poyga-uzunligi.png` — Tezkor poyga paneli: 5 · 10 · 25 % · 50 % · 100 %, "34 aylana · 152,2 km"
5. `10-davom-ettirish-va-alp-kartasi.png` — bosh menyuda "▶ Poygani davom ettirish" kartasi va Alp Halqasi kartasi
6. `11-mualliflar-tum.png` — Mualliflar oynasida TUM / LGPL-3.0 satri
7. `12-alp-halqasi.png` — Alp Halqasi poygada
8. `13a-…oldin…`, `13-…keyin…` — optimizatsiyadan oldin / keyin bir xil sahna (ko'rinish bir xil)
9. `14-garaj.png` — birlashtirilgan garaj devorlari
