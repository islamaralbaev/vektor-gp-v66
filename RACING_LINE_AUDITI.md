# Vektor GP · Racing line auditi

`vektor-gp-v41-tracks.zip` bazasi bilan taqqoslandi. Sakkizta ichki trassa va generatsiya qilingan `VGP-12345-MFFD` tekshirildi. Local Spa va Baku City arxivda topilmadi. Maxsus trassalar ham shu generator orqali hisoblanadi. Trassa konfiguratsiya fayllari, yo‘l meshlarining shakli, pit yo‘li, bolid modellari va kameralar saqlandi.

## Eski ranglar va yangi tavsiya

- Eski yo‘l chizig‘i yashilni gaz, sariqni lift yoki yengil tormoz, qizilni 9 m/s² dan yuqori tormozlanish uchun ishlatgan. Qizil boshlanishidan oldin 8 namunagacha yashil uchastkani sariqqa aylantirgan. Eski debug panelidagi ranglar esa trassadagi nisbiy maqsad tezligini ko‘rsatgan.
- Yangi yo‘l chizig‘i va debug paneli bir xil quruq referensni ko‘rsatadi. Yashil to‘liq gaz, sariq qisman gaz yoki gazsiz yurish, qizil tormoz. Debug panelidagi yozuv sariqning ikki holatini ajratadi va shu nuqtadagi tezlikni alohida chiqaradi.
- Gazsiz yurish uchun hisoblangan profil tezlikning pasayishini talab qiladi va bu pasayishga gazni qo‘yib yuborish kifoya. Qisman gaz tezlikni saqlash yoki cheklangan tezlanish uchun kerak. ERS balans hisobidan foydalaniladi. Tavsiya strategik lift-and-coast bo‘yicha alohida buyruq bermaydi.
- Expert AI va o‘yinchining pedal yordamchilari bir xil geometriya va hisob modelidan foydalanadi. Ularning profili bolid va setupga mos keshlanadi. Shina va namlik ta’siri haydash davomida mahalliy grip orqali qo‘llanadi. Active aero zonalaridagi rejalashtirilgan past qarshilik hisobga olinadi. Amaldagi flap, energiya va grip holati fizikada ishlaydi. Yo‘ldagi chiziq quruq bazaviy referensni ko‘rsatishda qoladi.
- Eski tezlik hisobida butun aylana uchun markaziy chiziq qadami ishlatilgan. Oldinga tezlanish hisobidan keyingi tormoz cheklovi keyingi tezlanishlarni qayta tekshirmagan. Yangi profil 3D trayektoriyadagi har bir segment masofasi bilan ikki yo‘nalishda qayta yechiladi. Aylana chegarasi ham shu tenglamalarga kiradi.
- Eski doimiy 0.07 rad (~4°) rul zaxirasi yengil egri yo‘lda sun’iy tezlik limitini keltirib chiqargan. Rul zaxirasi endi lateral kuch talabi bilan ortadi. Port Lazuritdagi 1156 m, Oydin 2026’dagi 1308 m va Shamolgohdagi 1004 m atrofidagi uzoq gazsiz bo‘laklar shu hisobga aloqador edi. Kuchli burilishdagi zaxira saqlanadi.
- Model g‘ildirak sirtini, sirt qarshiligini, yuk va egrilikni, nishabni, bankni, uzatmani, tormoz bosimi/biasini va umumiy shina gripini hisobga oladi. Model tormoz rejasida shina bo‘yicha hisoblangan maksimumning 64 foizidan foydalanib, pedal va rul javobi uchun zaxira qoldiradi. Qisqa oldindan qarash bilan birga bu AI sinovlarida kech tormozlashni tuzatdi. Lazurit pit kirishidan oldingi oxirgi burilishda pit buyrug‘i tormoz prognozini o‘chirib qo‘yar edi. Rampagacha trayektoriya prognozi va pit tormozidan kuchlirog‘i qo‘llanadi. Bolidning fizik mu koeffitsiyentlari, maksimal tormoz kuchi va damping qiymatlari saqlandi.
- Ikki o‘q ostida davom etadigan past kerblarga ruxsat beriladi. Devor va yo‘l cheti chegaralari bolid o‘lchami va burilish geometriyasi bilan toraytiriladi. Zid tashqi pinlar uchun bitta yaroqli oraliq saqlanadi. Ayrim avtomatik aero zonalarining oxiri yangi tormoz nuqtalariga mos siljigan, eng uzun uchastkalar tartibi ham o‘zgarishi mumkin. Oydin 2026’ning maxsus to‘rtta zonasi aynan saqlandi.

## Aylana sinovi

Expert, BASE_CAR, quruq yo‘l, QUALY, pace 1.0, Rapier va 60 Hz. Har ikki versiyada barcha aylanalar toza, uchtadan sektor qayd etilgan. Vaqtlar soniyada. Referens — hisoblangan trayektoriya va tezlik bo‘yicha integrallangan vaqt. AI vaqti fizik simulyatsiyadan olingan. O‘zgarishlar global minimal aylana kafolatini bermaydi.

| Trassa | Referens oldin → keyin | Expert oldin → keyin | G‘ildirak yaroqsiz sirtga chiqishi | Devor bilan kesishish | Eski majburiy sariq, m | Yangi gazsiz, m |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Port Lazurit Street Circuit | 85.81 → 84.11 | 83.15 → 83.16 | 0 | 0 | 218 | 48 |
| Chimgan Hills | 82.03 → 79.47 | 80.43 → 79.13 | 0 | 0 | 56 | 48 |
| Neon Bay Night Race | 87.16 → 84.50 | 84.46 → 83.37 | 0 | 0 | 168 | 24 |
| Oydin ko‘rfaz — 2016 | 119.23 → 113.95 | 115.69 → 114.29 | 0 | 0 | 178 | 24 |
| Oydin ko‘rfaz — 2026 | 115.98 → 108.95 | 110.67 → 108.47 | 0 | 0 | 144 | 24 |
| Greenwood Forest Circuit | 80.49 → 78.85 | 79.41 → 78.87 | 0 | 0 | 62 | 54 |
| Shamolgoh Ring | 67.60 → 64.46 | 66.55 → 64.66 | 0 | 0 | 42 | 80 |
| Chorsu Grand Circuit | 83.88 → 80.98 | 81.67 → 80.17 | 0 | 0 | 70 | 50 |
| Zarbor Speedway | 77.88 → 74.12 | 75.87 → 73.37 | 0 | 0 | 62 | 18 |

Yaroqsiz sirt hisobiga qum, shag‘al, o‘t, tashqi beton va baland sausage kerb kiradi. Past kerb va bo‘yoq yaroqli. Chekka nazorati to‘rt g‘ildirak nuqtasida, devor nazorati bolid tanasining butun uzunligi va ketma-ket pozitsiyalar bo‘yicha bajariladi. Yangi chiziqda bolidning barcha to‘rt g‘ildiragi bir vaqtda track limits’dan chiqqan namuna yo‘q. Profilning har bir qadami, jumladan start/finish ulanishi, tezlanish, tormozlanish va lateral tezlik chegaralaridan o‘tgan.

## Tormoz va chiqish nuqtalari

Masofa start/finishdan trassa markaziy chizig‘i bo‘ylab, yaqin metrgacha yaxlitlangan. Har bir trassada eski profildagi eng katta tezlik yo‘qotishli qizil tormoz uchastkasini olib, yangi profildagi mos burilish atrofi bilan solishtirdim. Eski tormoz nuqtasi eski qizilning boshi. Yangi tormoz nuqtasi pedal bo‘yicha tormoz boshlanishi. Gaz nuqtasi ayni uchastkadan keyingi birinchi to‘liq gaz segmenti.

| Trassa | Tormoz boshlanishi oldin → keyin, m | Kirish tezligi oldin → keyin, km/soat | To‘liq gaz oldin → keyin, m | Start/finish tezlik qadami, km/soat |
| --- | ---: | ---: | ---: | ---: |
| Port Lazurit Street Circuit | 224 → 214 | 280 → 297 | 332 → 326 | 0.50 |
| Chimgan Hills | 4439 → 4429 | 255 → 277 | 4555 → 4547 | 0.23 |
| Neon Bay Night Race | 1918 → 1890 | 278 → 324 | 2022 → 2018 | 0.27 |
| Oydin ko‘rfaz — 2016 | 3305 → 3303 | 267 → 276 | 3421 → 3419 | 0.39 |
| Oydin ko‘rfaz — 2026 | 3420 → 3416 | 266 → 279 | 3542 → 3540 | 0.89 |
| Greenwood Forest Circuit | 4563 → 4561 | 242 → 244 | 4643 → 4629 | 0.55 |
| Shamolgoh Ring | 1722 → 1724 | 183 → 183 | 1786 → 1780 | 0.32 |
| Chorsu Grand Circuit | 3162 → 3144 | 279 → 310 | 3292 → 3290 | 0.78 |
| Zarbor Speedway | 3090 → 3084 | 279 → 292 | 3190 → 3188 | 0.26 |
## Eski avtomatik sariq uchastkalarning to‘liq ro‘yxati

Quyidagilar eski algoritmda avval yashil bo‘lgan va tormoz oldidagi 8 namunali qoida tufayli sariqqa o‘zgargan barcha ketma-ket uchastkalar. Yangi ustunda yo‘lga tavsiya qilingan pedallar va ularning masofasi berilgan. Har bir olib tashlangan eski avtomatik sariqning sababi bir xil. Uning boshlanishi fizik kuchlarga bog‘lanmagan va u haqiqiy gazsiz yurish ma’lumoti sifatida ajratilmagan. Yangi profilda to‘liq gaz — tezlanish imkoniyati bor, qisman gaz — tezlik cheklovi yoki ushlab turish, gazsiz — qarshilik va motor tormozlanishi yetadi, tormoz — pedal kerak. Masofalar yaxlitlangan. Oxiri boshidan kichik bo‘lsa, uchastka start/finishni kesib o‘tadi.

| Trassa | Eski sariq, m | Yangi pedal taqsimoti, m |
| --- | ---: | --- |
| Port Lazurit Street Circuit | 462–478 | to‘liq gaz 16 |
| Port Lazurit Street Circuit | 618–634 | to‘liq gaz 16 |
| Port Lazurit Street Circuit | 1408–1424 | to‘liq gaz 16 |
| Port Lazurit Street Circuit | 1762–1778 | to‘liq gaz 16 |
| Port Lazurit Street Circuit | 1844–1852 | to‘liq gaz 8 |
| Port Lazurit Street Circuit | 2126–2142 | to‘liq gaz 16 |
| Port Lazurit Street Circuit | 2386–2402 | to‘liq gaz 16 |
| Port Lazurit Street Circuit | 2668–2684 | to‘liq gaz 16 |
| Port Lazurit Street Circuit | 3174–3190 | to‘liq gaz 14, tormoz 2 |
| Port Lazurit Street Circuit | 3358–3374 | to‘liq gaz 16 |
| Port Lazurit Street Circuit | 3538–3554 | to‘liq gaz 16 |
| Port Lazurit Street Circuit | 3686–3702 | to‘liq gaz 14, qisman gaz 2 |
| Port Lazurit Street Circuit | 3728–3730 | gazsiz 2 |
| Port Lazurit Street Circuit | 3766–3782 | to‘liq gaz 16 |
| Port Lazurit Street Circuit | 3932–3948 | to‘liq gaz 16 |
| Chimgan Hills | 1712–1728 | tormoz 16 |
| Chimgan Hills | 1796–1812 | to‘liq gaz 14, tormoz 2 |
| Chimgan Hills | 1940–1956 | to‘liq gaz 12, qisman gaz 2, tormoz 2 |
| Chimgan Hills | 2166–2174 | to‘liq gaz 6, tormoz 2 |
| Neon Bay Night Race | 854–860 | to‘liq gaz 6 |
| Neon Bay Night Race | 974–990 | to‘liq gaz 14, tormoz 2 |
| Neon Bay Night Race | 2038–2042 | to‘liq gaz 4 |
| Neon Bay Night Race | 2302–2318 | to‘liq gaz 14, tormoz 2 |
| Neon Bay Night Race | 2376–2388 | to‘liq gaz 10, tormoz 2 |
| Neon Bay Night Race | 3014–3024 | to‘liq gaz 10 |
| Neon Bay Night Race | 3116–3120 | to‘liq gaz 4 |
| Neon Bay Night Race | 3128–3132 | to‘liq gaz 4 |
| Neon Bay Night Race | 3406–3414 | to‘liq gaz 8 |
| Neon Bay Night Race | 3974–3990 | to‘liq gaz 14, tormoz 2 |
| Neon Bay Night Race | 4006–4022 | to‘liq gaz 14, tormoz 2 |
| Neon Bay Night Race | 4032–4046 | to‘liq gaz 12, tormoz 2 |
| Neon Bay Night Race | 4090–4098 | to‘liq gaz 8 |
| Neon Bay Night Race | 4304–4320 | to‘liq gaz 16 |
| Neon Bay Night Race | 4368–4370 | gazsiz 2 |
| Neon Bay Night Race | 4512–4528 | to‘liq gaz 16 |
| Oydin ko‘rfaz — 2016 | 322–338 | to‘liq gaz 16 |
| Oydin ko‘rfaz — 2016 | 676–678 | to‘liq gaz 2 |
| Oydin ko‘rfaz — 2016 | 1746–1762 | to‘liq gaz 16 |
| Oydin ko‘rfaz — 2016 | 1942–1958 | to‘liq gaz 16 |
| Oydin ko‘rfaz — 2016 | 2352–2368 | to‘liq gaz 16 |
| Oydin ko‘rfaz — 2016 | 2540–2556 | to‘liq gaz 16 |
| Oydin ko‘rfaz — 2016 | 2769–2785 | to‘liq gaz 14, qisman gaz 2 |
| Oydin ko‘rfaz — 2016 | 3801–3817 | to‘liq gaz 16 |
| Oydin ko‘rfaz — 2016 | 3975–3991 | to‘liq gaz 16 |
| Oydin ko‘rfaz — 2016 | 4103–4119 | to‘liq gaz 16 |
| Oydin ko‘rfaz — 2016 | 4223–4239 | to‘liq gaz 16 |
| Oydin ko‘rfaz — 2016 | 4563–4579 | to‘liq gaz 16 |
| Oydin ko‘rfaz — 2026 | 508–524 | to‘liq gaz 16 |
| Oydin ko‘rfaz — 2026 | 848–864 | to‘liq gaz 16 |
| Oydin ko‘rfaz — 2026 | 1906–1922 | to‘liq gaz 16 |
| Oydin ko‘rfaz — 2026 | 2096–2112 | to‘liq gaz 16 |
| Oydin ko‘rfaz — 2026 | 2688–2704 | to‘liq gaz 16 |
| Oydin ko‘rfaz — 2026 | 2904–2920 | to‘liq gaz 16 |
| Oydin ko‘rfaz — 2026 | 4536–4552 | to‘liq gaz 16 |
| Oydin ko‘rfaz — 2026 | 4644–4660 | to‘liq gaz 16 |
| Oydin ko‘rfaz — 2026 | 4680–4696 | to‘liq gaz 14, tormoz 2 |
| Greenwood Forest Circuit | 456–462 | to‘liq gaz 4, tormoz 2 |
| Greenwood Forest Circuit | 908–924 | to‘liq gaz 14, tormoz 2 |
| Greenwood Forest Circuit | 3210–3212 | to‘liq gaz 2 |
| Greenwood Forest Circuit | 3512–3518 | to‘liq gaz 4, tormoz 2 |
| Greenwood Forest Circuit | 3694–3696 | to‘liq gaz 2 |
| Greenwood Forest Circuit | 4317–4327 | to‘liq gaz 10 |
| Greenwood Forest Circuit | 4547–4563 | to‘liq gaz 14, tormoz 2 |
| Greenwood Forest Circuit | 4629–4633 | to‘liq gaz 4 |
| Shamolgoh Ring | 2622–2638 | to‘liq gaz 14, tormoz 2 |
| Shamolgoh Ring | 3828–3844 | to‘liq gaz 14, tormoz 2 |
| Shamolgoh Ring | 4014–4024 | to‘liq gaz 10 |
| Chorsu Grand Circuit | 1356–1364 | to‘liq gaz 8 |
| Chorsu Grand Circuit | 3374–3390 | to‘liq gaz 16 |
| Chorsu Grand Circuit | 3426–3440 | to‘liq gaz 14 |
| Chorsu Grand Circuit | 3514–3530 | to‘liq gaz 16 |
| Chorsu Grand Circuit | 3594–3610 | to‘liq gaz 16 |
| Zarbor Speedway | 1164–1178 | to‘liq gaz 12, qisman gaz 2 |
| Zarbor Speedway | 2632–2648 | to‘liq gaz 12, tormoz 4 |
| Zarbor Speedway | 3542–3558 | to‘liq gaz 14, tormoz 2 |
| Zarbor Speedway | 4294–4310 | to‘liq gaz 14, tormoz 2 |
## O‘zgargan kod

| Fayl | Vazifasi |
| --- | --- |
| `src/tracks/racingLine.ts` | `usableLimits`, `pinCorners`, `computeRacingLine` va `lineFromOffsets`. G‘ildirak/devor masofalari, zid pinlar va geometriya keshi. |
| `src/tracks/buildTrack.ts` | `computeSpeedProfile`, `fullThrottleRuns` va aero zonalarning tayyorlanish tartibi. Yopiq tezlik konverti, pedal, rang va chegaralar. |
| `src/physics/model.ts`, `src/physics/activeAero.ts` | `gripAccel` ochiq flapni ham baholaydi. `straightAhead` tormoz tavsiyasini va egrilikni tekshiradi. |
| `src/ai/profile.ts`, `src/ai/driver.ts`, `src/ai/trackSim.ts` | Setup bo‘yicha kesh, haqiqiy segment uzunligi bo‘yicha tormoz, oldindan qarash va simulyatsiya keshining yangi versiyasi. |
| `src/input/controls.ts`, `src/game/session.ts` | `autoThrottle`, `autoBrake` va `Session.applySetup`. Profil va amaldagi shina gripiga bog‘langan avtomatik pedallar. |
| `src/ui/LineDebug.tsx`, `src/ui/HUD.tsx`, `src/tracks/trackGeometry.ts`, `src/i18n/strings.ts`, `src/main.tsx` | Chiziq ranglari, debug yozuvlari va target tezligi. |
| `src/ai/sim.ts`, `scripts/physics/racing-audit.ts`, `scripts/physics/ai-test.ts`, `package.json` | Simulyatsiyadagi hodisa koordinatasi va qayta ishga tushiriladigan audit. |

## Tekshiruv

- `npm run test:racing-audit` sakkizta ichki trassa va bitta generatsiya qilingan trassani tekshirdi. Quruq referens va Expert profilidan tashqari, `0.65` grip va pasaytirilgan tormoz bosimi uchun profil ham hisoblandi. Kesh bir xil setup’ni qayta ishlatdi va boshqa tormoz bosimi uchun yangi profil berdi.
- `npm run test:controls` Chorsu, Greenwood va Oydin 2016’da avtomatik pedallar bilan ikki aylanadan o‘tdi. Devor kontakti 0.
- `npm run build`, `test:physics`, `test:track-upgrades`, `test:lan`, `test:aero`, `test:start`, `test:stability` va `test:pit` bajarildi. AI testi Chorsu va Oydin ko‘rfazning ikkala versiyasida 20 bolid bilan uchtadan aylana oldi. 2026 variantida belgilangan Expert vaqti yo‘qligi sabab sinov limiti o‘lchangan yakka aylana vaqtidan hisoblandi. 2026 poygasida eski bazada 5 bolid chiqib ketgan, yangi sinovda 0. Eng tez besh AI bo‘yicha tirbandlikdagi vaqt farqi avval +4.16…+6.86%, hozir −0.59…+0.63%. LAN testi lokal jarayonlardan foydalandi. GPU testi bajarilmadi.
- Mahalliy Spa va Baku City’da yo‘lni yukla. Uzun to‘g‘rida yashildan tormozga o‘tishni, ketma-ket chap/o‘ng burilishlarni va start/finish orqali tezlikni tekshir. Sariq ko‘ringanda LineDebug’dagi “qisman gaz” yoki “gazsiz yurish” yozuvini solishtir. Oydin 2026’da 19→1 aero zonasi, Chorsuda avvalgi kerblar yonidan o‘tish, real Chrome/RTX’da FPS va interaktiv boshqaruvni tekshir.
