# Vektor GP v52 — yengil Fizika v2, Monoposto uslubidagi interfeys, tiniq tasvir

## 1. Fizika v2 yengillashdi (xulqi o'zgarmadi)
O'lchov: 20 ta mashina, bitta 60 Hz qadam (`npm run bench:physics` uslubida):
* v50/v51: 0,263 ms → v52: ~0,13–0,17 ms (taxminan 2 barobar tez). O'rta (v1): 0,063 ms.

Nima o'zgardi:
* g'ildirak tezligining "implicit" qadamidagi kuch qiyaligi endi aniq formula bilan hisoblanadi
  (oldin shina modeli ikki marta chaqirilardi: qiymat + chekli ayirma) — `fxAndSlope`, `src/physics/v2/tyreMF.ts`;
* shinaning cho'qqi qiymatlari (κmax, αmax) va rul burchagining sin/cos'i har qadamda bir marta;
* oldingi g'ildiraklar uchun keraksiz "lateral grip share" hisobi olib tashlandi;
* ichki qadamlar 8 → 6 (g'ildirak tezligi implicit yechiladi, barqaror).

Tekshiruvlar: `test:physics-v2`, `test:race`, `test:session`, `test:tyres`, `test:controls`,
`test:throttle v2` (Lazurit/Chorsu aylanalari, eskirgan balonda gaz bilan burilish — spin yo'q) — hammasi OK.

## 2. Android interfeysi — Monoposto uslubida
Yangi "Monoposto" joylashuvlari (Sozlamalar → Sensorli boshqaruv; standart: **Monoposto (tugmalar)**):
* **Monoposto (tugmalar)** — ◀ ▶ chap pastda, yonida 2×3 dumaloq tugmalar (kamera, ERS rejimi, orqaga qarash,
  PIT, OVERTAKE ⚡, AERO), o'ng pastda qovurg'ali TORMOZ va GAZ pedallari;
* **Monoposto (qiyshaytirish)** — o'yindagidek: telefonni burib boshqarish, tormoz chap, gaz o'ng burchakda.
* Qo'lda uzatma tanlanganda + / − dumaloq tugmalari pedallar yonida.
* HUD: chap tepada poyga jadvali (yetakchilar + siz), yonida dumaloq xarita, o'ng tepada S1/S2/S3,
  aylana vaqti, eng yaxshi/oxirgi, o'rin, ostida kichik panel (tezlik, uzatma, oborot chiroqlari, batareya).
* Eski joylashuvlar (Klassik, Qiyshaytirish, Bitta qo'l) ham qoldi; tugmalarni sozlash muharriri yangi joylashuvlarda ham ishlaydi.

## 3. Tasvir tiniqligi
Sabab: telefonda tasvir ekran o'lchamining kichik qismida chizilardi — Past grafikada 1 CSS pikselga 0,75 piksel
(2,6× zichlikdagi ekranda kenglikning ~29 %), ustiga dinamik o'lcham FPS 55 dan tushsa yana 0,75 ga kamaytirardi.
Yangi sozlama **"Tasvir aniqligi"**:
* **Tiniq** (standart) — har qanday grafikada kamida 1 CSS pikselga 1 piksel (Past 1,25 / O'rta 1,5 / Yuqori 2),
  dinamik o'lcham faqat ~38 FPS dan pastda va 1 dan pastga tushmaydi;
* **Maksimal** — ekranning o'z zichligida, dinamik o'lcham yo'q;
* **Tejamkor** — eski xatti-harakat (kuchsiz telefonlar uchun).
Monopostoga o'xshash eng sodda ko'rinish uchun: Grafika = Past, Tasvir aniqligi = Tiniq yoki Maksimal.

## 4. Android
`VektorGP-v52.apk` — versionCode 5, 1.7-v52, v51 ustidan o'rnatiladi (o'sha imzo).
