# Vektor GP v59 — AI trenirovkasi, jasorat, ovoz, VSC/SC uzatma cheklovi, kuzatish rejimi

Versiya: 2.4-v59 (versionCode 14), eski versiya ustidan o'rnatiladi (bir xil kalit). Alp Halqasiga tegilmadi.

## 1. Trenirovka natijasi endi poygada ishlaydi
Topilgan sabablar (nega trenirovkadan keyin AI "avvalgidek" haydardi):

| Sabab | Nima bo'lardi | Tuzatish |
|---|---|---|
| v56 dagi daraja jadvali (har trassa × daraja tezligi) har doim trenirovka natijasidan ustun edi | Trenirovka qilingan genom chizig'i ishlatilardi, lekin **tezlik eskicha** qolardi | O'zingiz trenirovka qilgan (yoki import qilgan) natija bo'lsa: Expert aynan trenirovkadagi tezlikda, boshqa darajalar jadvaldagi farq bilan (`src/ai/racePace.ts`) |
| Genom "xavfsizlik" bilan o'chirilardi: shina tutishi mutlaq 0,985 dan past bo'lsa — eski profil | Sovuq / issiq trassalarda (Chimgan) genom poyganing ~80 % ida o'chiq edi (o'rtacha og'irlik 0,16) | Endi shu shina to'plamining **o'z eng yaxshi** tutishiga nisbatan: eskirgan / qizib ketgan shinada baribir xavfsiz profilga qaytadi. Chimgan: 0,16 → 0,84, Lazurit: 0,94 → 1,00 |
| "O'chirish" tugmasi o'yin bilan kelgan genomni ham o'chirib qo'yardi (qayta ishga tushirguncha) | — | "Asl holatga qaytarish": o'yin bilan kelgan genomga darhol qaytadi |

Trenirovka oynasida holat ko'rinadi: **"Poygada faol: sizning trenirovkangiz · Expert tezligi ×1,036 (trenirovkadagi)"**
yoki "ishlatilmaydi: sabab" (masalan "fizika o'zgargan — qayta o'rgating"), sana, avlodlar soni, eng yaxshi aylana.
Natija localStorage da (`vektor-gp:v1:ai-trained:<trassa>`) — ilova qayta ochilganda va APK yangilanganda saqlanib
qoladi (bir xil imzo, bir xil ilova). Eski fayllar buzilmaydi: ishlatilmaydi va sababi yoziladi.

Sinov `npm run test:v59` (1-qism): saqlash → poygada tezlik = trenirovka, darajalar farqi saqlangan, AI genomi ulangan,
"qayta yuklash"dan keyin ham shu genom, "Asl holatga qaytarish", eski fayl — hammasi OK.

## 2. AI jasorati
O'zgarishlar (`src/ai/driver.ts`):
* Har haydovchining o'z tezligi ±0,5 % va bir necha aylanada o'zgaradigan "formasi" ±0,4 % — bir xil robotlar
  "poyezd" bo'lib yurardi, hech kim yaqinlasha olmasdi.
* Hujumchining yonga chiqishi: maqsad mashina burilishga yo'l olganda uning 1,8 s keyingi joyi taxmin qilinib, deyarli
  har bir urinish bekor qilinardi (144 tadan 144) — endi 1,1 s, yonga tezroq chiqadi (3,2–3,6 m/s), maqsad mashina
  yonma-yon kelganda joy qoldirishi kerak (kerb chetidagi hujumchi "ichkariga" tortilmaydi).
* Burilish oldidan yonma-yon kelgan mashinaga ichki tomonni beradi (haqiqiy poygadagidek); trassa torayganda orqadagi
  mashina yo'l beradi.
* Himoyachi endi to'liq energiya (E) bilan javob bermaydi — hujumchining ustunligi slipstream + "Quvib o'tish
  rejimi"; bu rejim 2026 qoidasidagidek 337 km/soatgacha to'liq quvvat beradi (avval 310).
* Ekspert eng jasur (×1,2), Oson eng ehtiyotkor (×0,7).

Sinov: 20 mashina, 10 aylana, "Qiyin", o'yindagidek (qo'shimcha tezlik farqisiz), test:racecraft:

| Trassa | Quvib o'tishlar jami (v58 → v59) | 1-aylanadan keyin (v58 → v59) | Tegishlar AI–AI (v58 → v59) |
|---|---|---|---|
| Lazurit | 30 → 15 | 0 → 0 | 0 → 0 |
| Chimgan | 8 → 7 | 0 → 1 | 0 → 2 |
| Chorsu | 3 → 12 | 1 → 6 | 0 → 4 |

(1-aylanadagi quvib o'tishlar — startdagi aralashish. Tegishlar yengil, 2,4 m/s gacha, shikastsiz; Lazuritdagi 7
tegish sinovdagi "o'yinchi" mashinasini boshqargan AI bilan.)

Halol aytaman: 1-aylanadan keyingi trekdagi quvib o'tishlar ko'paydi, lekin 35–60 ga yetmadi. Sababi — hamma AI
bir xil mashina va bir xil chiziqda; tezliklar farqi katta bo'lganda (sinovda ±8 %) quvib o'tishlar 39 ta bo'ldi,
lekin orqadan urilishlar ham keskin ko'paydi (kuzatish mantig'i katta tezlik farqiga mo'ljallanmagan). Buni tuzatish
uchun kuzatish va tormozlash mantig'ini qayta yozish kerak — keyingi versiyaga qoldirdim, bu versiyada xavfsizlikni
buzmadim (urilishlar faqat 1,5–2,5 m/s yengil tegishlar, shikastsiz).

AI darajalari tekshirildi (ai:eval): Lazurit Ekspert trenirovka genomi to'liq ishlagani uchun +2,2 % gacha tezlashdi —
jadval to'g'rilandi (+3,0 %). Qolganlar o'z oralig'ida.

**"Real" rejimda SC/VSC ehtimoli**: rejalashtirilgan nosozlik ehtimoli oshirildi — 100 % poygada ~40–50 % (trassaga
qarab), 25 % da ~20 %. (v58: ~18 % va qisqa poygalarda deyarli yo'q.)

## 3. AI mashinalari ovozi
* Hamma mashinalar tanlangan dvigatel ovozida (standart "2026 V6 v2"); endi ularda ham yonish / chiqindi shovqini bor
  (avval faqat ton edi).
* Eng yaqin 4 ta mashina (Past grafikada 3 ta) to'liq ovoz: masofa bilan pasayadi, yonidan o'tganda Doppler, stereo.
* Qolgan hamma mashinalar (600 m gacha) — bitta umumiy "uzoqdagi peleton" ovozi (darajasi ularning yig'indisi,
  balandligi o'rtacha aylanish).
* Protsessor: 8 s audio render, 19 mashina — v58 ~450–490 ms (3 ovoz), v59 ~520–540 ms (4 ovoz + shovqin + fon):
  ~+10 %, bitta yadroning ~6–7 % i.
* Kuzatish rejimida o'zingizning dvigatelingiz o'chadi, kuzatilayotgan mashina kameradan eshitiladi.

## 4. VSC va SC: uzatma cheklovi (o'yinchi ham, AI ham)
* **VSC**: 3-uzatmadan yuqori emas — cheklov tezligi 3-uzatmaning eng yuqori aylanishdagi tezligi (**≈ 132 km/soat**).
  Avtomat 4-ga o'tmaydi, mexanik uzatmada 4-ga o'tish bloklangan, yuqori uzatmadagi mashinaga quvvat berilmaydi va u
  imkon bo'lishi bilan pastga o'tadi; 3-uzatmada qattiq limiter.
* **SC**: SC mashinasi / navbat orqasiga yetib olgunga qadar 7-uzatmadan yuqori emas (**≈ 291 km/soat**). 120 m
  ichida yetib olgach — "SC ORQASIDA", navbat tezligida.
* HUD: banner ichida **"MAKS 3-UZATMA · ≤ 132 KM/S"** / **"MAKS 7-UZATMA · ≤ 291 KM/S"** / yashil **"SC ORQASIDA"**.
* Delta jarimasi olib tashlandi (cheklovni buzib bo'lmaydi), delta ko'rsatilaveradi.
* AI cheklov tezligigacha tormozlaydi (haydovchi kabi).

Sinov (rc-test, 9 trassa, har 1/4 s da har bir mashina, VSC boshlanganidan 4 s keyin):

| Trassa | VSC: tekshiruv / oshgan | VSC eng yuqori tezlik | SC: tekshiruv / oshgan | SC eng yuqori (yetib olguncha) |
|---|---|---|---|---|
| Lazurit | 54 285 / 0 | 119 km/soat | 26 515 / 0 | 254 km/soat |
| Alp Halqasi | 21 920 / 0 | 125 | 8 974 / 0 | 271 |
| Chimgan | 21 920 / 0 | 131 | 9 691 / 0 | 283 |
| Greenwood | 21 920 / 0 | 121 | 5 714 / 0 | 262 |
| Shamolgoh | 21 928 / 0 | 129 | 10 076 / 0 | 280 |
| Neon Bay | 21 920 / 0 | 127 | 15 264 / 0 | 277 |
| Oydin ko'rfaz — 2026 | 21 920 / 0 | 120 | 39 816 / 0 | 254 |
| Chorsu | 21 920 / 0 | 129 | 3 990 / 0 | 280 |
| Chorsu v2 | 21 920 / 0 | 133 | 5 774 / 0 | 288 |

Hech bir mashina uzatmadan ham, tezlikdan ham oshmadi.

## 5. Kuzatish rejimi
* Ochiladi: mashina chiqib ketganda ("Kuzatish" tugmasi), marradan keyin (natijalar oynasida "Kuzatish"), pauzada
  ("Poygadan chiqib kuzatish" — poyga davom etayotganda, yoki chiqib ketgandan keyin "Poygani kuzatish").
* Boshqaruv: ◀ ▶ (pozitsiya tartibida), **Yetakchi**, **Safety car** (SC orqasidagi mashina, TV kamera), **Eng yaqin
  jang**; kameralar **TV / Ortdan / Kokpit**; tezlik **×1 ×2 ×4**; **Natijalarga o'tish** (jonli natijalar).
* Panel: haydovchi ismi, rangi, jamoasi, o'rni, tezlik, uzatma, shina (rang, qolgan %), oldingi / keyingi bilan farq.
* Kuzatishda HUD dagi o'z asboblaringiz yashirinadi, bayroq banneri kuzatilayotgan mashina haqida.
* Telefonda tugmalar katta (44 px), past ekranda ixchamlashadi.

## 6. Qo'shimcha (ro'yxatdagi kamchiliklardan)
* **SC/VSC paytida saqlangan poyga**: davom ettirilganda o'sha holat (SC yoki VSC) davom etadi va odatdagidek tugaydi.
* **Ikki xil shina qoidasi** (50 % va 100 %, quruq): o'yinchi kamida ikki xil quruq kompaund ishlatishi kerak —
  10 va 3 aylana qolganda eslatma, buzilsa marrada **+30 s**. AI ham birinchi to'xtashda kompaundni albatta almashtiradi.
* Kompyuterning past oynasida shina vidjeti minikarta ostiga ko'chdi (oraliq qutilarini yopmaydi).

## 7. Grafika optimizatsiyasi
**Uzoq mashina butunlay birlashtirildi**: 120 m dan uzoqdagi butun (shikastsiz) mashina — kuzov, qanotlar, g'ildiraklar,
shinalar — bitta material uchun bitta mesh (g'ildirak aylanishi, rul, flaplar u masofada ko'rinmaydi). Shikastlangan
mashina, pit-stopdagi mashina va yaqin mashinalar oldingidek.

O'lchov: 20 mashina, O'rta grafika, 960×440, poyganing 60-soniyasi (peleton cho'zilgan), bir xil sahna.

| | v58 | v59 |
|---|---|---|
| Alp Halqasi: kadrdagi chizish chaqiruvlari | 532 | 339 (−36 %) |
| Chorsu (uzoq mashina kam ko'rinadi) | 255 | 250 |
| Uzoqdagi bitta mashina (120 m+) | 30–32 chaqiruv | 12 chaqiruv |
| Uchburchaklar | o'zgarmadi (~15 ming / uzoq mashina) | |
| Xotira | — | +~230 geometriya (har uzoq mashinaga bittadan birlashtirilgan nusxa) |

v58 bilan birga hisoblaganda (v57 → v59) Alp Halqasi startida chizish chaqiruvlari ~1 100 → ~340 dan 430 gacha.

## 8. Sinovlar
| Sinov | Natija |
|---|---|
| test:v59 (trenirovka, genom og'irligi, SC/VSC paytida saqlash, ikki shina qoidasi) | 21/21 OK |
| rc-test (sariq / VSC / SC × 9 trassa, uzatma cheklovi bilan) | 162/162 OK |
| test:session, test:race, test:physics-v2, test:controls, test:pit, test:start, test:stands, test:terrain | OK |
| length-test (jadval, saqlash/davom ettirish) | OK |
| ai:eval (8 trassa × o'rta / ekspert) | hammasi oralig'ida (Lazurit ekspert to'g'rilandi); urilish 0, chiqib ketish 0 |
| test:racecraft | yuqoridagi jadval |
| Audio protsessor (8 s render, 19 mashina) | v58 ~450–490 ms → v59 ~520–540 ms |
| APK | 2.4-v59 (versionCode 14), v2+v3 imzo, eski kalit |

## 9. Skrinshotlar (`docs/v59/`)
1. `1-trenirovka-holati.png` — "Poygada faol: sizning trenirovkangiz · Expert tezligi ×1,036", sana, avlodlar, "Asl holatga qaytarish"
2. `2-vsc-3-uzatma.png` — VSC: "MAKS 3-UZATMA · ≤ 132 KM/S", mashina 3-uzatmada 129 km/soat
3. `3-sc-7-uzatma.png` — SC orqasiga yetguncha: "MAKS 7-UZATMA · ≤ 291 KM/S", 7-uzatma
4. `4-sc-orqasida.png` — yetib olgach: yashil "SC ORQASIDA"
5. `5-kuzatish-safety-car.png` — kuzatish rejimi, "Safety car" tugmasi (TV kamera), panel: haydovchi, tezlik, uzatma, shina
6. `6-kuzatish-eng-yaqin-jang.png` — "Eng yaqin jang": P2 vs P1 0,4 s
7. `7-kuzatish-telefon-ekrani.png` — kichik (telefon) ekranda kuzatish paneli
8. `8-uzoq-mashinalar-birlashtirilgan.png` — uzoqdagi mashinalar birlashtirilgan holda (ko'rinish o'zgarmagan)
