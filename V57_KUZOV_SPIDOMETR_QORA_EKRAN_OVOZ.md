# Vektor GP v57 — kuzov qiyshayishi, spidometr, qora ekran, ovoz v2

## 1. Aylanib ketganda kuzov oldi-orqasi ko'tarilib tushishi
**Sabab:** bo'ylama tezlanish `car.ax` mashinaga nisbatan oldinga tezlik `u` ning o'zgarishidan olinardi.
Aylanishda tezlik yo'nalishi mashinaga nisbatan buriladi (u → v), shuning uchun u bir zumda +270 dan −170 km/soatga
sakraydi va o'yin buni 41 g "tezlanish" deb o'qirdi. Kuzov qiyshayishi (va og'irlik ko'chishi fizikasi ham) shu
noto'g'ri qiymatdan hisoblanardi.

**Tuzatish** (src/physics/carPhysics.ts):
* Kuzov koordinatalarida to'g'ri tezlanish: `ax = du/dt − r·v` (r — burilish tezligi). Oddiy haydashda r·v bir necha
  yuzdan bir g, aylanishda esa aynan "soxta" qismni olib tashlaydi. Tekshirildi: teskari ishora bilan ±7 g qoladi,
  to'g'ri ishora bilan ≤ 2,3 g (shinalar beradigan kuch).
* Chegara: ax ±7 g; kuzov oldi-orqasi ±1,2°, yon tomonga ±2° (osma yurishi kabi). Model kuzovi bu qiymatga silliq
  boradi (avvalgidek).

| 270 km/soatda majburiy aylanish (SPIN=1) | Oldin (v56) | Keyin (v57) |
|---|---|---|
| Eng katta "tezlanish" | 407 m/s² (41 g) | 22 m/s² (Lazurit), 66 m/s² (Chimgan, devor) |
| Kuzov oldi-orqasi, eng ko'p | 6,2° (0,2 s da +4,9° → −6,1°) | 0,34° (Lazurit), 1,0° (Chimgan) |
| Kuzov yon tomonga, eng ko'p | 1,3° | 1,3° |
| Oddiy haydash, oldi-orqasi | −0,11 … +0,49° | −0,11 … +0,55° (o'zgarmadi) |

Skrinshot: `v57-aylanish.png` — aylanish va devorga tegish, kuzov tekis, tezlik bir tekis kamayadi.

## 2. Spidometr va vites
* HUD tezligi endi haqiqiy tezlik `√(u² + v²)` — sirpanish/aylanishda ham (oldin 265 → 75 → 211 → 19).
* Avtomatik vites mashina ~17° dan ko'p sirpanayotganda yoki aylanayotganda almashmaydi (g'ildirak tezligi u paytda
  mashina tezligi emas); keyin kerakli vitesga bir necha almashtirishda tushadi. Sinovda: 7 → 5 → 4 → 2 → 1,
  faqat pastga, tartibsiz sakrash yo'q.
* Xuddi shu xato topilib tuzatildi: dvigatel/shamol ovozi tezligi, kamera (FOV, tebranish), telemetriya, practice
  statistikasi (maksimal tezlik, masofa). G'ildirak aylanish animatsiyasi `u` da qoldi (to'g'ri).

## 3. "Qayta boshlash" dan keyingi qora ekran
**Sabab:** v56 da parda ortida sahna chizilmaydigan qilindi; qayta boshlashda parda qayta chiqmas edi
(holati eski sessiyadan qolgan) va foiz hisoblagichi "tayyor" holatda qolgan edi.
**Tuzatish:** yangi sessiya kelishi bilan parda qayta ko'tariladi, progress "Sessiya" bosqichidan qayta boshlanadi.
Sinov (Lazurit, pauza → Qayta boshlash): practice, poyga, vaqtga qarshi — 0,15 s da parda "Mashinalar · 62 %",
0,6 s da "Birinchi kadrlar · 95 %", 1,5 s da poyga ko'rinadi. Qora kadr yo'q.
(O'yinda alohida kvalifikatsiya rejimi yo'q.) Skrinshotlar: `v57-qayta-boshlash-*.png`.

## 4. Ovoz
Sozlamalar → Ovoz → Dvigatel ovozi: **Klassik / 2026 V6 / 2026 V6 v2** (standart: v2).
* 2026 V6 v2 — v56.1 dagi yozuvga moslangan ovoz (11 160 rpm da garmonikalar 0,4 dB, shovqin 1,0 dB, polosalar
  1,4 dB farq — qayta tekshirildi).
* 2026 V6 — v56 dagi birinchi variant (git tarixidan).
* v56.1 da "2026 V6" ni tanlagan o'yinchilarda u avtomatik "2026 V6 v2" ga o'tadi.
* Uchalasining bir xil aylanadagi namunasi: `v57_ovozlar_Klassik_V6_V6v2.m4a` (14 s dan, ketma-ket).

## 5. Testlar
test:physics-v2, test:controls, test:session, test:race, test:stands — hammasi OK.
ai:eval (8 trassa × 4 daraja): hammasi maqsad oralig'ida (Ekspert +3,0…3,9 %, Qiyin +5,0…6,0 %, O'rta +7,1…8,4 %,
Oson +11,4…12,2 %), urilish 0, chiqib ketgan 0.
