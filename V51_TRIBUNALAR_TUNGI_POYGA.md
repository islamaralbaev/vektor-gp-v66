# Vektor GP v51 — tribunalar, fanatlar tutuni, tungi poyga

## 1. Tribunalar joylashuvi (hamma trassalar tekshirildi)
Eski tribunalar to'g'ri quti edi va burilishlarda trassaga kirib qolardi (Oydin ko'rfaz — 146 nuqta,
Shamolgoh — 36, Lazurit — 26). Endi har bir tribuna `src/tracks/scenery/stands/plan.ts` rejalashtiruvchisi
orqali qo'yiladi:

* trassa, pit-leyn va pit binosidan kamida 2,2 m uzoqlik (to'siqdan keyin 4,5 m);
* Oydin ko'rfaz 3D modeli (koloso, mehmonxona, sobor, ko'priklar) — `moonlit_2026.footprint.ts`
  (GLB'dan olingan 4 m to'r, `scripts/scenery/glb-footprint.py`);
* Chorsu: gumbazlar, metro, madrasa, sirk, bozor pavilonlari;
* boshqa tribunalar bilan to'qnashmaydi;
* to'g'ri kelmasa — avval tashqariga suriladi, keyin qisqartiriladi, keyin qatorlari kamaytiriladi.

Teskari tomondan: daraxtlar, shahar binolari, osmono'par binolar, Chorsu uylari/do'konlari/mashinalari,
reklama shitlari, marshal budkalari va chiroqlar endi tribuna joyiga qo'yilmaydi (`standBlocked`).

Tekshiruv: `npm run test:stands` — 8 ta trassada 0 ta kesishish.

| Trassa | Eski | Yangi |
|---|---|---|
| Lazurit | 2 (1 tasi trassaga kirgan) | 4 (asosiy, burchakka qaragan, 2 ta yoy) |
| Chimgan | 3 | 6 (3 ta yoy) |
| Neon Bay | 2 | 5 (3 ta yoy) |
| Oydin ko'rfaz 2026 | 5 (3 tasi trassaga kirgan) | 7 (4 ta yoy, 2 ta burchakka qaragan) |
| Greenwood | 3 | 6 |
| Shamolgoh | 6 (2 tasi kirgan) | 8 (yarim aylana tribuna ham bor) |
| Chorsu | 4 | 6 |
| Chorsu v2 | 2 | 5 |

## 2. Har xil, haqiqiy tribunalar (`stands/geometry.ts`)
Turlari (rasmlardagidek):
* **asosiy** — start to'g'risida, 24 qator, katta tomli (Zandvoort);
* **konsol tomli** — tomi trassa tomonga ko'tarilgan (Sochi);
* **soyabon tomli** — bir qator soyabon shaklidagi tom bo'laklari (Shanxay);
* **ochiq (iskala)** — vaqtinchalik po'lat iskala, tomsiz (Monreal);
* **yoy** — burilishning tashqi tomoni bo'ylab chorak yoki yarim aylana (Barselona);
* **burchakka qaragan** — burilish cho'qqisiga qarab burilgan to'g'ri tribuna.

Har bir qator haqiqiy: zina pog'onasi (tread + riser), o'rindiq suyanchiqlari (rangli bloklar),
o'tirgan tomoshabinlar (har qatorda, ~90–98% to'la, qo'l ko'targanlar, sharf ko'targanlar, kepkalilar),
har ~20 m da o'tish zinalari, old devorda reklama, yon devorlar, orqa devor va yo'lak, tom ustunlari.
Olomon tebranadi (to'lqin), qatorlarda bayroqlar hilpiraydi.

## 3. Fanatlarning rangli tutuni
Tribunalarda mash'ala yoqiladi: to'q sariq, qizil, sariq, ko'k, yashil, binafsha, pushti, oq tutun
ko'tariladi va shamolda suzadi; har bir mash'ala o'z vaqtida yonadi/o'chadi. Hammasi GPU'da hisoblanadi
(Past grafikada kamroq zarracha).

## 4. Tungi poyga — hamma trassada
* Menyuda har bir trassaga **«Tungi poyga»** qo'shildi (Oydin ko'rfaz, Marina va Neon Bay'da oldindan bor edi).
* Yo'l chekkasida yonib turgan chiroqlar (34 m oralig'ida, navbatma-navbat) va ularning asfaltdagi yorug'lik dog'lari.
* Tribunalar tomiga o'rnatilgan projektorlar (ochiq tribunalarda — orqasidagi machtalarda), yengil nur
  va trassadagi yorug'lik; reklama va olomon biroz yoritiladi.
* Bularning hammasi **faqat tunda** yaratiladi — kunduzgi poygada yo'q.

## 5. Android
`VektorGP-v51.apk` — versionCode 4, 1.6-v51, eski versiya ustidan o'rnatiladi (xuddi shu imzo).

Manbalar: tribunalar, tutun va tungi yoritish — o'z kodimiz (begona kod ko'chirilmadi).
