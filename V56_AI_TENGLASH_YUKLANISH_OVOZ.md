# Vektor GP v56 — AI darajalari tenglandi, xavfsiz o'rgatilgan AI, tezroq yuklanish, "2026 V6" ovozi

## 0. Ovoz (yuborilgan 3 ta audio)
* Honda, Mercedes va onboard yozuvlari tahlil qilindi: asosiy ohang — yonish chastotasi (~550 Hz, ≈11 000 rpm),
  ½ va 1½ barobarida kuchli garmonikalar (−13…−15 dB), oraliqda zich past garmonikalar (−25…−35 dB).
* Yozuvlarning o'zi o'yinga qo'yilmadi (mualliflik huquqi); faqat o'lchangan garmonika darajalari bo'yicha sintezator
  qayta qurildi. Sozlamalar → Ovoz → **Dvigatel ovozi: Klassik / 2026 V6** (standart: Klassik).

## 1. AI darajalari hamma trassada teng
* Har trassa va har daraja uchun o'z tezlik koeffitsienti `k` (src/ai/levelCalib.ts, `AI_LEVEL_CALIB`).
  Maqsad (eng yaxshi poyga aylanasi idealdan): Ekspert +3–4 %, Qiyin +5–6 %, O'rta +7–9 %, Oson +11–13 %.
* Topish: `npm run ai:calibrate` — 10 mashinali 3 aylanali poygalar, o'lchangan % bo'yicha `k` tuzatiladi
  (secant), 2–3 iteratsiya. O'rgatilgan genomlar qo'shilgach jadval ular bilan qayta kalibrlandi.
* Kalibrlangan trassada poyga yuklanishida AI uchun aylana simulyatsiyasi endi kerak emas (yuklanish ham tezroq).
* Tekshiruv: `npm run ai:eval` (8 trassa × 4 daraja), `test:race`, `test:session` — hammasi OK.

| Trassa | Daraja | Oldin (v55) | Keyin (v56) | Maqsad | Urilish oldin → keyin | Chiqib ketgan | Quvib o‘tish |
|---|---|---|---|---|---|---|---|
| Lazurit | Oson | +15.3 % | **+12.0 %** | 11–13 % | 0 → 0 | 0 | ~42 |
| Lazurit | O‘rta | +9.2 % | **+7.8 %** | 7–9 % | 0 → 0 | 0 | ~41 |
| Lazurit | Qiyin | +7.1 % | **+6.0 %** | 5–6 % | 0 → 0 | 0 | ~42 |
| Lazurit | Ekspert | +4.9 % | **+3.0 %** | 3–4 % | 0 → 0 | 0 | ~55 |
| Chimgan | Oson | +20.2 % | **+12.1 %** | 11–13 % | 0 → 0 | 0 | ~36 |
| Chimgan | O‘rta | +13.7 % | **+8.0 %** | 7–9 % | 0 → 0 | 0 | ~41 |
| Chimgan | Qiyin | +10.3 % | **+5.3 %** | 5–6 % | 0 → 0 | 0 | ~38 |
| Chimgan | Ekspert | +8.4 % | **+3.3 %** | 3–4 % | 0 → 0 | 0 | ~41 |
| Greenwood | Oson | +19.8 % | **+12.0 %** | 11–13 % | 0 → 0 | 0 | ~38 |
| Greenwood | O‘rta | +13.6 % | **+7.9 %** | 7–9 % | 0 → 0 | 0 | ~41 |
| Greenwood | Qiyin | +10.0 % | **+5.1 %** | 5–6 % | 0 → 0 | 0 | ~41 |
| Greenwood | Ekspert | +8.0 % | **+3.3 %** | 3–4 % | 0 → 0 | 0 | ~41 |
| Shamolgoh | Oson | +21.2 % | **+11.9 %** | 11–13 % | 0 → 0 | 0 | ~35 |
| Shamolgoh | O‘rta | +15.1 % | **+8.0 %** | 7–9 % | 0 → 0 | 0 | ~36 |
| Shamolgoh | Qiyin | +12.0 % | **+5.4 %** | 5–6 % | 0 → 0 | 0 | ~36 |
| Shamolgoh | Ekspert | +10.1 % | **+3.4 %** | 3–4 % | 0 → 0 | 0 | ~45 |
| Neon Bay | Oson | +17.4 % | **+11.7 %** | 11–13 % | 0 → 0 | 0 | ~38 |
| Neon Bay | O‘rta | +11.4 % | **+8.3 %** | 7–9 % | 0 → 0 | 0 | ~39 |
| Neon Bay | Qiyin | +7.9 % | **+5.4 %** | 5–6 % | 0 → 0 | 0 | ~39 |
| Neon Bay | Ekspert | +5.9 % | **+3.2 %** | 3–4 % | 0 → 0 | 0 | ~37 |
| Oydin ko‘rfaz 2026 | Oson | +12.4 % | **+11.7 %** | 11–13 % | 0 → 0 | 0 | ~44 |
| Oydin ko‘rfaz 2026 | O‘rta | +7.6 % | **+7.1 %** | 7–9 % | 4 → 0 | 0 | ~43 |
| Oydin ko‘rfaz 2026 | Qiyin | +5.5 % | **+5.7 %** | 5–6 % | 4 → 0 | 0 | ~44 |
| Oydin ko‘rfaz 2026 | Ekspert | +4.6 % | **+3.2 %** | 3–4 % | 2 → 0 | 0 | ~44 |
| Chorsu | Oson | +16.9 % | **+12.0 %** | 11–13 % | 0 → 0 | 0 | ~41 |
| Chorsu | O‘rta | +10.9 % | **+7.9 %** | 7–9 % | 0 → 0 | 0 | ~41 |
| Chorsu | Qiyin | +8.5 % | **+5.4 %** | 5–6 % | 0 → 0 | 0 | ~41 |
| Chorsu | Ekspert | +6.8 % | **+3.5 %** | 3–4 % | 0 → 0 | 0 | ~41 |
| Chorsu v2 | Oson | +13.8 % | **+12.0 %** | 11–13 % | 0 → 0 | 0 | ~42 |
| Chorsu v2 | O‘rta | +8.7 % | **+7.8 %** | 7–9 % | 0 → 0 | 0 | ~41 |
| Chorsu v2 | Qiyin | +6.5 % | **+5.1 %** | 5–6 % | 0 → 0 | 0 | ~41 |
| Chorsu v2 | Ekspert | +5.2 % | **+3.9 %** | 3–4 % | 0 → 0 | 0 | ~41 |

Oldin bir xil "Ekspert" Chimgan/Shamolgohda +8…10 %, Oydin ko'rfazda +4,6 % edi; endi hamma joyda +3…4 %.
Urilish — 3 aylanali 10 mashinali poygada (zarb > 3 G); oldin Oydin ko'rfazda 2–4 ta, endi 0.

## 2. O'rgatilgan AI genomlari — har qanday sharoitda xavfsiz
* **Mashg'ulot sharoitlari** (src/ai/training/ghostRun.ts, `TRAIN_CONDS`): issiq aylana + har avlodda navbatma-navbat:
  sovuq shinalar (45 °C, joyidan qo'zg'alish — out-lap), 45 % yeyilgan shinalar, to'liq yoqilg'i + ERS o'chiq,
  QUALY, 60 % yeyilgan. Shina modeli (harorat, yeyilish) poygadagidek ishlaydi va AI uni sezadi.
* **Katta jarimalar:** trassa chegarasi 1,5 → 4 s, devor 3 → 10 s, aylanib ketish 8 → 20 s.
* **Xavfsizlik qatlami** (src/ai/driver.ts, `updateSafety`): shina sovuq/yeyilgan (ushlash < 95,5 % —
  o'sha birikmaning issiq yangi shinasiga nisbatan), poyga startidan keyingi 30 s, pit-leyn va pitdan chiqqandan
  keyingi 20–40 s davomida genom silliq (sekundiga ≤ 0,5) standart AI chizig'i va tezligiga qaytariladi.
  (Birinchi variantda keskin almashish Chimganda pitga kirishda devorga urdirdi — tuzatildi.)
* **Trassa chegarasi (Oydin ko'rfaz):** genomli mashinaning markazi biror joyda chetdan chiqadimi — alohida
  o'lchandi (scripts/ai/diag/limits.ts): 8 trassaning hech birida chiqmaydi; tezlik burilishlarda bir tekis yutilgan.
* **Mashg'ulot:** har trassa 15–16 daqiqa (80 bot). Oxirida genom 6 sharoitning hammasida tekshiriladi va standart
  AI tomon masshtablanadi (×1 / 0,75 / 0,5 / 0,25): hamma sharoitda toza bo'lgan eng kuchli masshtab olinadi
  (`scripts/ai/genome-verify.ts`). ×1 ko'p trassada "to'liq yoqilg'i + ERS o'chiq" sharoitida xato qildi — shuning uchun ×0,75/×0,5.
* **Qabul (faqat to'liq o'tganlar o'yinga):** `npm run ai:robust` (4 daraja + 10 aylanali pit-stopli poyga) va
  `GENOME=… test:session` (garaj → sovuq out-lap → issiq aylanalar → pitga kirish → poygada pit-stop).
  8 trassaning 8 tasi o'tdi → src/data/ai/trained-*.json.

| Trassa | Masshtab | Standart: Ekspert aylana / urilish / chiqish / ketgan | O‘rgatilgan: Ekspert aylana / urilish / chiqish / ketgan | 10 aylana (pit bilan): urilish / ketgan / pit / pitdan keyin xato | Sessiya testi | Natija |
|---|---|---|---|---|---|---|
| Lazurit | ×0.75 | +3.9 % / 0 / 0 / 0 | +2.4 % / 0 / 0 / 0 | 0 / 0 / 0 / 0 (standart: 0 / 0 / 0 / 0) | OK | O‘TDI |
| Chimgan | ×0.75 | +3.6 % / 0 / 0 / 0 | +3.0 % / 0 / 0 / 0 | 0 / 0 / 0 / 0 (standart: 0 / 0 / 0 / 0) | OK | O‘TDI |
| Greenwood | ×1 | +3.5 % / 0 / 0 / 0 | +2.5 % / 0 / 0 / 0 | 0 / 0 / 1 / 0 (standart: 2 / 0 / 0 / 0) | OK | O‘TDI |
| Shamolgoh | ×0.75 | +3.7 % / 0 / 0 / 0 | +2.8 % / 0 / 0 / 0 | 0 / 0 / 0 / 0 (standart: 0 / 0 / 0 / 0) | OK | O‘TDI |
| Neon Bay | ×0.5 | +3.7 % / 0 / 0 / 0 | +2.9 % / 0 / 0 / 0 | 0 / 0 / 5 / 0 (standart: 0 / 0 / 1 / 0) | OK | O‘TDI |
| Oydin ko‘rfaz 2026 | ×0.75 | +3.5 % / 6 / 0 / 0 | +-1.0 % / 0 / 0 / 0 | 0 / 0 / 0 / 0 (standart: 2 / 0 / 0 / 0) | OK | O‘TDI |
| Chorsu | ×0.75 | +3.6 % / 0 / 0 / 0 | +2.2 % / 0 / 0 / 0 | 0 / 0 / 1 / 0 (standart: 0 / 0 / 0 / 0) | OK | O‘TDI |
| Chorsu v2 | ×0.75 | +3.7 % / 0 / 0 / 0 | +2.0 % / 0 / 0 / 0 | 0 / 0 / 0 / 0 (standart: 0 / 0 / 0 / 0) | OK | O‘TDI |

(O'rgatilgan ustunidagi % — qabul paytidagi, darajalar qayta kalibrlanishidan oldingi qiymat; o'yindagi yakuniy
qiymatlar 1-jadvalda.)

## 3. Poyga yuklanishi
O'lchov: brauzer, dasturiy GPU (SwiftShader), Past grafika, poyga 10 mashina; "tayyor" = yuklanish pardasi ko'tariladi.
Birinchi = toza brauzer (kesh yo'q), keyingi = sahifa qayta yuklangan (IndexedDB va brauzer keshi bor).

| Trassa | Oldin birinchi | Keyin birinchi | Tezlashish | Oldin keyingi | Keyin keyingi | Tezlashish |
|---|---|---|---|---|---|---|
| Lazurit | 14,3 s | **4,8 s** | ×3,0 | 10,4 s | **3,6 s** | ×2,9 |
| Chorsu | 18,2 s | **6,0 s** | ×3,0 | 14,6 s | **4,6 s** | ×3,2 |
| Greenwood | 14,4 s | **4,8 s** | ×3,0 | 10,2 s | **3,3 s** | ×3,0 |

(Avval ko'rsatgan 19 / 26 s — test skriptining "parda ketdi" belgisi 12 ta sekin kadrni kutgani bilan; bir xil
mezon — "tayyor" — bo'yicha oldin 14–18 s edi.)

Bosqichlar (Chorsu, birinchi ishga tushirish):

| Bosqich | Oldin | Keyin |
|---|---|---|
| Trassa qurish + relyef + AI tayyorlash | 3,4 s (AI aylana simulyatsiyasi bilan) | 0,6 s |
| Sahna (React, trassa obyektlari) + mashinalar | 6,2 s | 2,1 s |
| Mashina modellari kutish | — | 0,8 s |
| Shaderlar kompilyatsiyasi + birinchi chizish | 3,1 s | 1,9 s |
| Birinchi kadrlar (pre-warm nuqtalari) | 5,5 s | 0,4 s |
| **Jami** | **18,2 s** | **6,0 s** |

Nima qilindi:
* Parda ortida sahna har kadr to'liq o'lchamda chizilmaydi (dasturiy/telefon GPU da har biri 0,3–0,5 s edi);
  pre-warm kichik oynaga (96×64) chizadi — shader va yuklashlar bir xil, piksellar deyarli bepul.
* Poygada AI uchun aylana simulyatsiyasi yo'q — 1-banddagi jadval.
* IndexedDB keshi: trassaning racing line'i (yangi), mashina geometriyasi (v53 dan); kesh birinchi navbatda o'qiladi.
* Shaderlar mashinalar qurilayotgan paytda parallel kompilyatsiya boshlanadi (compileAsync = KHR_parallel_shader_compile).
* Menyuda bo'sh paytda: kesh xotiraga o'qiladi, mashina modeli yuklanadi, oxirgi tanlangan trassa quriladi.
* Keyinga qoldirildi (parda ko'tarilgandan 0,6–1,2 s keyin, shaderlari yashirin holda kompilyatsiya qilinib):
  startdan 450 m dan uzoq tribunalar, daraxtlar, kunduzgi ko'cha chiroqlari (tunda chiroqlar darhol).
* Yuklanish ekranida haqiqiy foiz va bosqich nomi: "Trassa quriladi · 8 %", "Sahna quriladi · 26 %",
  "Grafika tayyorlanmoqda (shaderlar) · 62 %", "Birinchi kadrlar · 90 %".
* Sinab ko'rilib olib tashlangan: birinchi chizishdan oldin compileAsync tugashini kutish — SwiftShader'da keyingi
  ishga tushirishni ~1 s sekinlashtirdi.

Skrinshotlar: `v56-<trassa>-yuklanish-1/2.png`, `v56-<trassa>-poyga.png`.

## 4. Testlar
`test:session` (Chorsu, genom bilan), `test:race`, `test:stands`, `test:terrain`, `ai:eval` (32 poyga),
`ai:robust` (8 trassa), `GENOME=… test:session` (8 trassa) — hammasi OK.

## 5. Cheklovlar
* Telefondagi haqiqiy vaqtlarni bu yerda o'lchay olmadim (GPU yo'q); nisbatlar o'xshash bo'lishi kutiladi,
  ayniqsa "parda ortida chizmaslik" telefonda ham katta yutuq.
* Daraja jadvali va genomlar "v2" fizika darajasi uchun; boshqa fizika darajasida genom ishlatilmaydi,
  jadval esa qo'llanadi (farq ~1–2 %).

## v56.1 — "2026 V6" ovozi yozuvga moslab qayta qurildi (standart ovoz endi shu)
Nega oldin o'xshamagan edi (o'lchov bilan):
* 4–14 kHz oralig'i deyarli yo'q edi: faqat 48 ta garmonika (~4,4 kHz gacha) + past chastota filtri. Yozuvda esa
  shu oraliqda ⅓-oktava bo'yicha firing'dan atigi −10…−15 dB energiya bor — "qichqiriq" aynan shu.
* Yonish/chiqindi gaz shovqini (garmonikalar orasidagi keng polosali shovqin, −25…−35 dB) umuman yo'q edi.
* Ikkinchi, 0,4 % ga sozlangan nusxa "suzish" (chorus) va tanh qirqish yozuvda yo'q ranglar qo'shgan.
* Yuqori garmonikalar bir-biriga fazada qulflangan → davriy "zirillash"; yozuvda ular tasodifiy (silliq gurillash).

Yangi model (src/audio/engineAudio.ts): 1–72 garmonika (Honda yozuvidan o'lchangan, 11 160 rpm), 25–72-chilari
4 guruhda mustaqil mayda "suzish" bilan; keng polosali shovqin 2048 nuqtali filtr orqali (spektri yozuvdan, Hz da
qat'iy — rezonanslar aylanishga qarab siljimaydi); qirqish, past chastota filtri va chorus olib tashlandi.
Natija (bir xil 11 160 rpm): garmonikalar o'rtacha 0,3 dB, shovqin 1,0 dB, ⅓-oktava polosalar 1,4 dB farq;
yuqori chastota konvert modulyatsiyasi yozuvdagidek (0,01–0,06). O'yindagi aylanishlar (vites almashtirishda
10 300 → 11 900 rpm) yozuvdagi bilan bir xil diapazonda.
Yozuvning o'zi o'yinga qo'yilmagan (mualliflik huquqi). Fayllar: `ovoz_AB_yozuv_vs_oyin.m4a`,
`ovoz_2026V6_aylana.m4a`, `v2026_spektr_solishtirish.png`.
