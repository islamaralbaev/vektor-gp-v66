# Vektor GP v55 — trassa yuzasi, tungi rejim, HUD darajalari, tungi yoritish, grafika uslubi, AI mashg'uloti

## 1. Trassa ustidagi o't (tog'li trassalar)
Sabab: relyef 12 m lik to'r bo'yicha chiziqli to'ldirilardi; chuqurliklarda, qiya joylarda va yo'l qiyalab burilgan
yerlarda yer yuzasi asfaltdan **0,6 m gacha baland** chiqardi (Chimganda 56 ming nuqtaning 10 mingtasida).
Endi yo'l, kerblar va to'siqqacha bo'lgan yon qism ostidagi yer har doim sirtdan kamida 0,3 m past.
Tekshiruv: `npm run test:terrain` — 8 trassada 0 nuqta.
Chimgan va Greenwood: asfalt yana **+1 m** keng (asl kenglikdan +2 m), kerblar 1,1 → **1,7 m**, burilishga kirishdagi
kerb 24 → 34 m, chiqishdagi 35 → 48 m.

## 2. Tungi rejim
* Tribunalardagi rangli tutun faqat kunduzi.
* Tribuna projektorlarining asfaltdagi dog'lari va nurlari olib tashlandi (projektorlarning o'zi yonib turadi).
* Chorsu v1: eski shaharga kirishdagi yoy tribuna paxsa devor ortida qolib ketgan edi — endi tribunalar devor
  balandligini hisobga oladi (birinchi qator devordan baland) va hech qachon yonidagi yo'ldan past turmaydi.

## 3. Grafika uslubi
* Tog'lar: alohida konuslar o'rniga ikki qavat yumshoq tizma, osmon/tuman rangiga singib ketadi.
* Daraxtlar: har trassada 2 xil aniq shakl (asosiy + ~30 % ikkinchisi).
* Reklama va boshqa teksturalarda anizotropiya 4 → 12 (qiya qaraganda ham tiniq).
* Tribuna olomoni: qatorlar oralig'idagi qorong'i pog'ona ko'rinadi — uzoqdan aniq qatorlar.
Oldin/keyin: `v55-oldin-keyin-1.jpg`, `v55-oldin-keyin-2.jpg`.

## 4. Tungi yoritish
* Tun qorong'iroq (ambient 1,0 → 0,6, oy yorug'i 0,95 → 0,5).
* Haqiqiy yorug'lik: kameraga eng yaqin chiroqlarga ko'chib yuruvchi nuqtaviy yorug'liklar (Past 2, O'rta 4,
  Yuqori 6; soni o'zgarmaydi — shader qayta yig'ilmaydi; almashganda silliq so'nib/yonadi): mashinalar, devorlar va
  asfalt chiroq ostida yorishadi, oraliqlar xira.
* Hamma mashinalarning orqa qizil chirog'i tunda yorqin; kuzatilayotgan mashina oldida yumshoq oq nur.
* Telefonda FPS tushishini o'lchay olmadim (bu yerda GPU yo'q) — shuning uchun Pastda faqat 2 ta yorug'lik.

## 5. HUD darajalari (Sozlamalar → Grafika → HUD: To'liq / Ixcham / Minimal)
* **Ixcham** (telefonda standart): doim — o'rin, aylana, aylana vaqti, tezlik, uzatma, oldingi/keyingi mashinagacha
  farq (▲/▼); sektorlar va eng yaxshi/oxirgi aylana — sektor/aylana o'tganda 4,5 s; shina paneli — har 5 % eskirish
  yoki yangi shina bo'lganda 4 s; ERS/batareya/OVERTAKE/qanot — rejim o'zgarganda 3 s; vaqt paneliga bosilsa
  hammasi 5 s ko'rinadi.
* **Minimal**: faqat tezlik, uzatma, o'rin, aylana.
* Telefonda eng kichik yozuv 14 px.

## 6. AI mashg'uloti (hamma 8 trassa, genetik algoritm, har trassaga 11 daqiqa, 80 bot)
Har trassa uchun alohida genom o'rgatildi va poygada (9 AI, 3 aylana, 4 daraja) standart AI bilan solishtirildi
(jadval pastda). Natija aralash:
* **Chimgan, Greenwood, Chorsu, Chorsu v2**: o'rgatilgan AI har darajada 2–3 % tezroq, urilishsiz.
* **Lazurit** (Expertda 16 urilish), **Neon Bay** (≈50 urilish), **Shamolgoh** (urilish va chiqib ketish) — yomonroq.
* **Oydin ko'rfaz**: ideal aylanadan ham 4 % tez — trassa chegarasini kesayotgan bo'lishi mumkin.
* Muhim: Chorsu genomi sovuq shinada / ERS o'chiq holatda (pitdan chiqqan mashina) devorga urilib qoldi — ya'ni
  genomlar faqat o'rgatilgan sharoitda (iliq shina, poyga boshi) yaxshi. Pitdan chiqqan AI'lar urilib ketishi xavfi
  bor, shuning uchun **o'yinda standart AI qoldi**; o'rgatilgan fayllar `ai-training/v55/` (yaxshilari) va
  `ai-training/v55-rejected/` da — "AI mashg'ulot" ekranidan import qilib sinab ko'rish mumkin.
* Keyingi qadam: mashg'ulotni sovuq shina / pitdan chiqish / turli yoqilg'i sharoitlarida ham o'tkazish.
Mashg'ulot natijasi endi trassa geometriyasiga bog'langan (osmon, tribunalar o'zgarsa ham amal qiladi).
Baholash: `npm run ai:eval`.

| Trassa | Daraja | Standart AI: idealdan sekin / urilish | O‘rgatilgan AI: idealdan sekin / urilish / chiqib ketgan | Sinovdan o‘tdi |
|---|---|---|---|---|
| lazurit | easy | +15.3 % / 0 | +12.6 % / 0 / 0 | yo‘q |
| lazurit | medium | +9.2 % / 0 | +6.2 % / 0 / 0 | yo‘q |
| lazurit | hard | +7.1 % / 0 | +3.7 % / 0 / 0 | yo‘q |
| lazurit | expert | +4.9 % / 0 | +2.0 % / 16 / 0 | yo‘q |
| chimgan | easy | +20.2 % / 0 | +18.4 % / 0 / 0 | ha |
| chimgan | medium | +13.7 % / 0 | +12.1 % / 0 / 0 | ha |
| chimgan | hard | +10.3 % / 0 | +8.8 % / 0 / 0 | ha |
| chimgan | expert | +8.4 % / 0 | +7.1 % / 0 / 0 | ha |
| greenwood | easy | +19.8 % / 0 | +18.2 % / 0 / 0 | ha |
| greenwood | medium | +13.6 % / 0 | +11.8 % / 0 / 0 | ha |
| greenwood | hard | +10.0 % / 0 | +8.1 % / 0 / 0 | ha |
| greenwood | expert | +8.0 % / 0 | +6.2 % / 0 / 0 | ha |
| shamolgoh | easy | +21.2 % / 0 | +19.8 % / 4 / 0 | yo‘q |
| shamolgoh | medium | +15.1 % / 0 | +18.5 % / 8 / 2 | yo‘q |
| shamolgoh | hard | +12.0 % / 0 | +13.4 % / 22 / 3 | yo‘q |
| shamolgoh | expert | +10.1 % / 0 | +10.3 % / 41 / 4 | yo‘q |
| neonbay | easy | +17.4 % / 0 | +15.5 % / 0 / 0 | yo‘q |
| neonbay | medium | +11.4 % / 0 | +9.4 % / 0 / 0 | yo‘q |
| neonbay | hard | +7.9 % / 0 | +6.2 % / 52 / 0 | yo‘q |
| neonbay | expert | +5.9 % / 0 | +4.1 % / 50 / 1 | yo‘q |
| moonlit_2026 | easy | +12.4 % / 0 | +5.2 % / 0 / 0 | yo‘q |
| moonlit_2026 | medium | +7.6 % / 4 | +0.3 % / 0 / 0 | yo‘q |
| moonlit_2026 | hard | +5.5 % / 4 | -2.2 % / 0 / 0 | yo‘q |
| moonlit_2026 | expert | +4.6 % / 2 | -4.1 % / 0 / 0 | yo‘q |
| chorsu | easy | +16.9 % / 0 | +13.9 % / 0 / 0 | ha |
| chorsu | medium | +10.9 % / 0 | +8.2 % / 0 / 0 | ha |
| chorsu | hard | +8.5 % / 0 | +5.5 % / 0 / 0 | ha |
| chorsu | expert | +6.8 % / 0 | +3.8 % / 0 / 0 | ha |
| chorsu_v2 | easy | +13.8 % / 0 | +10.8 % / 0 / 0 | ha |
| chorsu_v2 | medium | +8.7 % / 0 | +6.2 % / 0 / 0 | ha |
| chorsu_v2 | hard | +6.5 % / 0 | +3.8 % / 0 / 0 | ha |
| chorsu_v2 | expert | +5.2 % / 0 | +2.7 % / 0 / 0 | ha |
## 7. Android
`VektorGP-v55.apk` — versionCode 9, 2.0-v55.
