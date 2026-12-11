# Vektor GP v53 — urilish, yuklanish tezligi, ovoz

## 1. Urilish jazosi yumshatildi
* Yangi shikastlanish darajasi **«Yengil»** — standart (eski «To'liq» sozlamasi bir marta unga o'tkazildi):
  mashina 1,6 barobar «chidamli», shikastning ta'siri (kuch yo'qotish, tortish, grip) 55 %,
  shikastlar to'planib qolsa ham mashina o'zi chiqib ketmaydi — pitgacha yetib boradi.
* Hamma darajalarda: **~80 km/s dan kam tezlik yo'qotgan zarba hech qachon poygadan chiqarmaydi**;
  g'ildirak faqat ~90 km/s dan katta, tik burchakli zarbada chiqadi (oldin 68 km/s yetardi).
* Tekshiruv: `npm run test:crash` — tezlik × burchak jadvali (Yengil: 140 km/s, 60° gacha poygada qoladi;
  To'liq: 80 km/s gacha hech narsa chiqarmaydi).

## 2. Yuklanish tezlashdi
O'lchov (Lazurit, poyga, 20 mashina, Past grafika; brauzerda dasturiy GPU bilan — telefonda raqamlar boshqacha,
nisbat muhim), «Poyga» bosilgandan pardasi ko'tarilguncha: **31 s → 19 s**; Chorsu: **43 s → 26 s**
(taxminan 1,6 barobar tez). Keyingi ishga tushirishlarda mashina hisoblari xotiradan olinadi.
* mashina kuzovini g'ildirak yo'lidan tozalash hisobi 2 barobar tez (tez rad etish) va **natija telefonda
  saqlanadi** (IndexedDB) — keyingi ishga tushirishda qayta hisoblanmaydi;
* «Grafika tayyorlanmoqda»: trassa bo'ylab 10 → 6 nuqta (Pastda 4), qo'shimcha kadrlar 24 → 8;
* yuklanish ekranidagi minimal kutish 1,4 s → 0,6 s.

## 3. Ovoz (hammasi sintez — fayl yo'q, litsenziya muammosi yo'q)
* Dvigatel V6 turbo-gibrid tartiblaridan qayta qurildi (oldingi «arra» tovush o'rniga): yarim tartiblar (xirillash),
  ikki qatlam, egzoz rezonansi; gaz bosilganda baland va yorqin, qo'yib yuborilganda pastroq;
* turbo hushtagi va gaz qo'yib yuborilganda «pssh»; MGU-K elektr g'uvillashi (tezlikka bog'liq);
* gaz qo'yib yuborilganda yuqori oborotda egzoz «paq-paq»lari; uzatma almashganda 40 ms o't o'chishi;
* **boshqa mashinalar**: eng yaqin 2–3 tasi eshitiladi — chap/o'ng, uzoqlik, Doppler (yaqinlashganda baland, uzoqlashganda past);
* **olomon**: har bir trassada tribunalar yaqinida kuchayadi;
* **start chiroqlari**: har qizil chiroqda «pip», chiroqlar o'chganda baland signal.
Namuna: `v53-dvigatel-namuna.wav` (to'liq gaz va uzatmalar → tormoz → yonidan o'tgan mashina).

## 4. Android
`VektorGP-v53.apk` — versionCode 6, 1.8-v53, v52 ustidan o'rnatiladi.

## v53.1 — dvigatel ovozi qayta (elektr motorga o'xshab qolgan edi)
Sabab: v53 dvigateli bir tekis garmonikalar to'plami edi (+ turbo hushtagi va MGU-K g'uvillashi) — juda «toza»,
shuning uchun elektr motor / Formula E kabi eshitilardi. Endi **yonish impulslari** modeli (AudioWorklet,
`src/audio/combustion.ts`): har bir alanga — egzozda qisqa so'nuvchi bosim zarbasi, har sikl biroz boshqacha
(±18 % kuch, vaqtda ozgina titrash), ikki silindr qatori biroz boshqa rezonansda jaranglaydi, past «gup» va yonish
shovqini; gaz qo'yib yuborilganda zaif va ba'zan «o'q uzmaydi» (paq-paq). Turbo hushtagi va MGU-K 3–5 barobar pasaytirildi.
Asosiy chastota to'g'ri: 10 700 ayl/min da ~535 Hz (V6: aylanishga 3 alanga). AudioWorklet bo'lmagan qurilmada eski ovoz.
