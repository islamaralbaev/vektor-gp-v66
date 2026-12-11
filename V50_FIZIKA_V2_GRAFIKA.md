# Vektor GP v50 — fizika tuzatishlari, Fizika v2 va grafika

Ishga tushirish: `ishga_tushirish.bat`. Sozlamalar → **Fizika darajasi**: Arkada / O‘rta realistik / Simulyator / **v2 (yangi, standart)**.
Eski saqlangan sozlamada «O‘rta» turgan bo‘lsa, bir marta v2 ga o‘tkaziladi; keyin tanlaganingiz saqlanadi.

## 1. Fizika: gaz bilan burilishdan chiqishda orqa sirpanishi (O‘rta realistik)

Telemetriya: `npm run test:throttle` (yangi `scripts/physics/throttle-oversteer.ts`), grafik `verification/v50-gaz-bilan-chiqish.png`.

Topilgan sabablar (o‘lchab isbotlangan):
1. **Traction control** orqa balonning yon tutishidan atigi 45 % ini (TC o‘rta: 22 %) qoldirardi — friction circle bo‘yicha
   bo‘ylama ulush √(1−0.45²) ≈ 89 %. Rul burilgan holda to‘liq gaz → orqa chegarada.
2. **MGU-K** pedal 85 % dan o‘tganda bir zumda (350 kW gacha) qo‘shilardi.
3. **«10 % yeyilishdan keyin»** — aslida yeyilish emas (10 % da tutish atigi 0.8 % kamayadi), balon harorati: Chorsu’da
   2-aylanadan orqa balonlar 113–117 °C (yumshoq balon oynasi 90–110 °C). Harorat jarimasi + cho‘qqidan keyingi
   qo‘shimcha yo‘qotish bir vaqtga to‘g‘ri keladi — yeyilish 10 % ga yetadigan payt.
4. To‘g‘ri yo‘lda «tortish» yo‘q: rul 0 da yaw tezligi 0 (tekis va haqiqiy trekda); yon siljish faqat yo‘lning o‘zi egilgani.

Tuzatishlar (`src/physics/physicsLevel.ts` jadvali; Simulyator v49 bilan bit-bit bir xil — barmoq izlari 1704439578 / 138555784):

| Parametr | Arkada | O‘rta | Simulyator |
|---|---|---|---|
| TC bilan orqa yon tutish zaxirasi (burilish ehtiyojidan, ≤) | 0.90 | 0.85 | — |
| TC o‘chiq holda zaxira | 0.60 | 0 | 0 |
| Gaz → moment silliqlash | 0.15 s | 0.12 s | 0 |
| MGU-K silliq qo‘shilishi | 0.40 s | 0.30 s | 0 |
| Balon holati (harorat / yeyilish) ta’siri | 50 % | 75 % | 100 % |
| Brake-by-wire (orqa kaliper motor tormoziga joy beradi) | ha | ha | yo‘q |

Natija (keyboard gazi, rul ushlab, eng og‘ir holatlar; β ≥ 30° = spin):

| Holat | v49 O‘rta | v50 O‘rta | v50 Fizika v2 |
|---|---|---|---|
| TC o‘rta, 220 km/soat, yangi balon | 31.2° SPIN | 4.8° | 5.3° |
| TC to‘liq, issiq orqa 125 °C, 220 | 30.8° SPIN | 4.8° | 4.9° |
| TC o‘rta, issiq orqa 125 °C, 220 | 29.9° SPIN | 5.6° | 6.1° |
| Chorsu 6 aylana, yeyilish 0→60 %, TC o‘rta — maks. β | 8.6° | 6.4° | 6.6° |
| Lazurit + Chorsu, yeyilish 0→60 %, spinlar (TC to‘liq / o‘rta) | 0 | 0 | 0 |

Yeyilish → tutish (O‘rta): 10 % — 0.6 %, 40 % — 2.5 %, 60 % — 3.8 %, keskin «jarlik» faqat 80 % dan keyin.
Tormozlab burilish (test:trailbrake) o‘zgarmadi: O‘rta 1.5° / 2.9° / 3.6° orqa sirpanish, 0 spin.
Orqa tormoz balansi 40 % + ABS o‘chiq — hamma darajada spin (REAR-BIAS LIMIT o‘tadi).
Expert AI aylanasi Simulyatorga nisbatan: O‘rta +0.08…+0.36 %, Arkada +0.15…+0.66 % (hammasi ±1 % ichida).

**Tormozni orqaga yuklash haqida:** orqa ulushini oshirish spinni ko‘paytiradi (F1 da 55–60 % old). Buning o‘rniga
2026 bolididagi kabi **brake-by-wire** qilindi: orqa o‘qdagi umumiy tormoz (kaliper + motor tormozi) balansdagi ulushdan oshmaydi.

## 2. Fizika v2 (yangi, standart)

Kod: `src/physics/v2/` + `carPhysics.ts` dagi v2 bloki. Manbalar va litsenziyalar: `docs/FIZIKA_V2_MANBALAR.md`, `licenses/`.
- Har g‘ildirak o‘z aylanish tezligiga ega (implicit Euler — har tezlikda barqaror), dvigatel inersiyasi uzatma orqali.
- Balon: Magic Formula oilasi, kombinatsiyalangan slip — **fastest-lap (MIT, Juan Manzanero) kodidan ko‘chirildi**,
  F1 balon cho‘qqi qiymatlari (Limebeer 2014) shu bazadan. apexsim, Open Car Dynamics (Apache-2.0) o‘rganildi;
  laptime-simulation (LGPL) faqat ilhom. Hammualliflar «Mualliflar» ekranida.
- Slip bo‘yicha ABS va TC (burilishda ham yon zaxira qoladi), LSD diff, brake-by-wire, 2026 o‘lchamlari (FIA C).

`npm run test:physics-v2` (v2 | Simulyator | O‘rta | taxminiy 2026):

| Sinov | Simulyator | O‘rta | v2 | 2026 (taxmin) |
|---|---|---|---|---|
| 0–100 km/soat | 2.57 s | 2.63 s | 2.60 s | ≈ 2.5–2.7 |
| 0–200 km/soat | 4.98 s | 5.07 s | 5.07 s | ≈ 4.6–5.2 |
| 300→80 km/soat tormoz | 75 m | 74 m | 78 m | ≈ 75–100 (hisob) |
| Tormoz cho‘qqisi, 320 km/soat | 5.09 g | 4.95 g | 4.64 g | ≈ 4.5–5.5 |
| Yon g: 100 / 175 / 250 km/soat | 2.40 / 3.25 / 4.30 | 2.40 / 3.25 / 4.30 | 2.35 / 3.25 / 4.40 | ≈ 2.2–2.6 / 3.0–3.5 / 4.0–4.8 |
| Maks. tezlik (rejimsiz / to‘g‘ri yo‘l rejimi) | 329.9 / 348.9 | 329.9 / 348.9 | 329.8 / 348.8 | ≈ 320–335 / 340–355 |

Eslatma: «2026» ustuni — rasmiy raqam emas, ommaviy ma’lumotdan hisoblangan taxmin.

- Expert AI aylanasi v2 da Simulyatorga nisbatan −0.25…+0.35 %; test:ai — hamma trekda maqsadga ±1 %.
- 20 mashina, 10 aylana, hard (Lazurit, v2): 0 to‘qnashuv, 0 spin, 0 trek chegarasi, 0 chiqib ketish.
- Yordamchilar bilan (TC, ABS) v2 da 0 spin; hamma yordamchi o‘chiq holda klaviatura gazi bilan v2 da orqa sirpanadi (realistik).
- Unumdorlik (shu kompyuter): v2 — 16 µs mashinaga, 20 mashina ≈ 0.33 ms/kadr (v1: 4 µs). Android’da o‘lchanmadi.

## 3. AI mashg‘ulot

Fizika o‘zgargani uchun eski natijalar (v49) **ishlatilmaydi** («eskirgan — qayta o‘rgating» deb ko‘rsatiladi).
Lazurit v2 da qayta o‘rgatildi (30 daqiqa, 48 avlod; v2 hisobi og‘irroq — bitta oqimda ×2.5 tezlik): eski Expert 1:22.998 → 1:20.238.
Fayl: `ai-training/vektor-ai-lazurit.json` («Import .json» bilan yuklanadi). Shu genom bilan 20 mashina, 10 aylana: 20 ta quvib o‘tish,
0 to‘qnashuv, 0 spin, 0 trek chegarasi.

## 4. Grafika: urilish va spin paytida

Sinov: `scripts/perf/crash.mjs` (devorga 150 va 250 km/soat, spin; har kadrda shader, tekstura, bufer, GC, NaN, GL xato).
Topildi va tuzatildi:
1. **NaN uchlar**: pit-yo‘lakdagi boks chizig‘i (start chizig‘idan oldingi garaj) manfiy indeks bilan qurilardi —
   24 ta NaN uch. Bunday uchburchaklar ba’zi GPU’larda «chiziq/boshqa rasm» bo‘lib chiqadi. Tuzatildi + yuklashda har qanday
   geometriyadagi NaN avtomatik tozalanadi.
2. **Dinamik o‘lcham**: urilish/spinda bir necha kadr sekinlashsa, canvas o‘lchami o‘zgartirilardi (frame buffer va
   render target’lar qayta yaratiladi — qotish va eski tasvir). Endi urilish/spindan keyin 3 s va bir sekundlik sekinlikda o‘zgarmaydi.
3. **Uchqunlar** kameraga yaqin katta kvadrat bo‘lib chizilardi — endi yumaloq yorug‘ sprite.
4. Debris bo‘laklari qayta ishlatiladi (urilishda yangi obyekt yaratilmaydi — GC kamroq).

Urilish va spin vaqtida: yangi shader 0, tekstura yuklash 0, NaN 0, GL xato 0, kontekst yo‘qolishi 0.
Bu server GPU’siz (dasturiy WebGL) — kadr vaqtini haqiqiy GPU’dagidek o‘lchab bo‘lmaydi; p99 < 25 ms ni o‘z kompyuteringizda tekshiring:
F3 (unumdorlik oynasi) → «Tiqilishlar (haydashda)», konsolda `vgpSpikes()`. Android: Chrome → `chrome://inspect` orqali shu buyruqlar.

## Testlar

tsc, build, test:physics (v2/O‘rta/Simulyator), test:physics-v2, test:stability-physics, test:ai, test:race,
test:racecraft, test:trailbrake, test:throttle, test:training, test:tyres, test:session, test:start, test:pit,
test:controls, test:lan — OK. Oldindan bor muammolar (v49 da ham): test:collision (.work faylisiz), test:boundary «stuck» xabarlari,
test:tyres Simulyator darajasida «agressiv ×1.09».
