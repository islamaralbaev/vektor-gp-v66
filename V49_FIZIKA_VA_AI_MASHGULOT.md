# Vektor GP v49 — Fizika darajasi va AI mashg‘ulot

Ishga tushirish: `ishga_tushirish.bat` (o‘zgarmagan). LAN o‘qituvchi serveri: `oqituvchi_server.bat`.

## 2-vazifa: Fizika darajasi (Sozlamalar → «Fizika darajasi»)

| Parametr | Arkada | O‘rta realistik (standart) | Simulyator (= v48) |
|---|---|---|---|
| Tormozlashda orqa yon tutishning saqlanadigan qismi | 0.92 | 0.86 | — |
| ABS orqada burilish uchun zaxira | 0.60 | 0.45 | 0 |
| Dvigatel tormozi kuchi | 0.50 | 0.75 | 1.00 |
| Pastga uzatishda dvigatel tormozining silliq oshishi | 0.35 s | 0.25 s | yo‘q |
| ABS dvigatel tormozini ham hisoblaydi | ha | ha | yo‘q |
| Bo‘ylama yuk ko‘chishi | 0.65 | 0.85 | 1.00 |

Jadval: `src/physics/physicsLevel.ts`. AI ham shu darajada haydaydi (profil va kalibrovka har daraja uchun alohida).
Multiplayerda xona egasining darajasi xona sozlamalari bilan yuboriladi.

Natijalar (`npm run test:trailbrake all`, `verification/trail-braking-telemetry.png`):
- Bir xil burilish, o‘yinchidek kirish (klaviatura tormozi, tormozlab burilish, avtomatik uzatma):
  Simulyator — orqa sirpanish 3.5° / 13.8° / 220–290 km/h da aylanib ketadi; O‘rta — 1.5° / 2.9° / 3.6°, aylanmaydi.
- Lazurit va Chorsu, 5 aylanadan: barcha darajalarda 0 ta spin.
- Orqa tormoz balansi ≤ 52 % + yordamchilar o‘chiq + katta rul: Simulyator va O‘rtada aylanib ketadi; REAR-BIAS LIMIT tekshiruvi o‘tadi.
- Simulyator darajasi v48 bilan bit-bit bir xil (barmoq izi 1704439578).
- Expert AI aylanasi darajalar orasida ±0.3 % ichida; test:ai, test:race, test:physics, test:stability-physics — OK.

## 3-vazifa: AI mashg‘ulot (Bosh menyu → «AI mashg‘ulot»)

- 100 ta arvoh bot (bir-biriga tegmaydi, faqat devorlar) bir vaqtda, o‘yindagi fizika, o‘sha AI haydovchisi, 60 Hz.
- Har bir bot genomi: har burilish uchun tormoz nuqtasi (±30 m), burilishga kirish (±15 m), apeks yon siljishi (±1.5 m),
  burilish tezligi (±3 %), chiqishda gaz vaqti (±20 m) va agressivligi (±2.5 %); har to‘g‘ri yo‘l uchun chiziq siljishi
  (±1.2 m) va Straight rejimidan foydalanish. Hammasi mavjud racing line va tezlik profili ustiga qo‘shiladi.
- Genetik algoritm: elita (5), har sektor bo‘yicha eng tezlardan chatishtirish, mutatsiya (15 % → 3 %),
  eng sekin 20 tasi eng yaxshi sektorlar aralashmasi bilan almashtiriladi. Jarimalar sektor bo‘yicha: trek chegarasi
  1.5 s, devor 3 s, spin 8 s, tugatmaslik 60 s. Seed bilan takrorlanadi.
- Web Worker’larda (yadrolar − 1, ko‘pi bilan 4), tezlik ×1 / ×4 / ×10 / Maks, standart 30 daqiqa.
- Natija: trek uchun eng yaxshi toza genom localStorage’ga saqlanadi, .json eksport/import. Saqlangan bo‘lsa shu trekdagi
  barcha poyga AI’lari undan foydalanadi (Expert = o‘rgatilgan tezlik, qolgan qiyinliklar odatdagi koeffitsiyentlar bilan).
  Fayl bo‘lmasa AI o‘zgarmaydi. Multiplayerda AI xona egasida hisoblanadi — egasining genomi ishlatiladi.
- Tayyor natija: `ai-training/vektor-ai-lazurit.json` (30 daqiqa, 122 avlod) — «Import .json» bilan yuklash mumkin.

Natijalar (Port Lazurit, O‘rta realistik, seed 1, `verification/ai-training-*`):

| Vaqt | Avlod | Eng yaxshi | O‘rtacha |
|---|---|---|---|
| 0 daq | 0 | 82.288 | 82.913 |
| 5 daq | 14 | 80.548 | 81.616 |
| 10 daq | 32 | 80.217 | 81.062 |
| 15 daq | 53 | 80.137 | 80.239 |
| 30 daq | 121 | 80.092 | 80.204 |

Eski Expert 1:22.822, maqsad 1:22.900 → o‘rgatilgan eng yaxshi toza aylana 1:20.092 (−2.73 s, −3.3 %).
Sektorlar: 26.019 / 28.858 / 25.215.

10 aylanali poyga, 20 mashina, hard (`TRAINED=… npm run test:racecraft lazurit 10 hard`):

| | Oddiy AI | O‘rgatilgan AI |
|---|---|---|
| Toza quvib o‘tishlar | 3 | 16 |
| To‘qnashuvlar (AI aybdor) | 0 (0) | 1 (1, 1-aylana, dv 1.9 m/s) |
| Spin / recover | 0 | 0 |
| Trek chegarasidan chiqish | 0 | 0 |
| Poyga vaqti | 14.9 daq | 14.5 daq |

Tezlik (bu kompyuterda, 2 yadroli server): 100 bot bitta oqimda ×4.3…×7.0 (o‘rtacha ×5.9); brauzerda 20 bot bilan
×10, 100 bot bilan ×4.6 (1 worker). 4+ yadroli kompyuterda 3 worker ishlaydi (taxminan ×15 kutiladi, o‘lchanmagan). Android’da o‘lchanmadi.
Mashg‘ulot paytida interfeys qotmaydi (kadr oralig‘i median 16.7 ms, maks 22.7 ms).

Testlar: `npm run test:training` (seed takrorlanishi, saqlash → qayta yuklash, eksport/import, AI genomni oladi),
test:ai, test:race, test:racecraft, test:physics, test:stability-physics, tsc, build — OK.
