# Vektor GP v62 — ixcham kuzatuv rejimi, telefonda PC menyusi, poyganing tugashi, front wing, SC poyga chizig'i, qora ekran himoyasi

Versiya: **2.7-v62**, versionCode **18**. APK avvalgi kalit bilan imzolangan, v61 ustidan o'rnatiladi.

## 1. Kuzatuv rejimi (Monoposto uslubida)
**Chap tomonda — 20 talik ingichka tablo:**
- yarim shaffof, orqa fon ko'rinib turadi;
- tepasida holat (**SAFETY CAR** / **VSC** yoki aylana) va aylana raqami;
- kuzatilayotgan mashina qizil bilan ajratiladi;
- chiqib ketganlarda **DNF**, diskvalifikatsiya qilinganlarda **DSQ** yoziladi;
- tablodagi istalgan haydovchiga bossangiz, o'shani kuzatasiz.

**Pastda — kichik ism yo'lagi:** o'rin, ism, jamoa, tezlik, uzatma, shina, oldingi va orqadagi mashinagacha oraliq. SC kuzatilayotganda uning tezligi ham chiqadi.

**Pastki o'ngda — kichik tugmalar:** ◀ ▶, Yetakchi, SC (u trassada bo'lsa), **🎥 Kamerani almashtirish** va **Natijalar**.
- "Kamerani almashtirish" bosilganda kameralar navbat bilan almashadi, tugmada joriy kamera nomi yoziladi.
- Eski 6 ta kamera tugmasi o'rniga shu bitta tugma qoldi.
- ×1 / ×2 / ×4 olib tashlandi.

Kuzatish paytida o'yinchining vaqt oynasi, katta SC banneri va kamera yozuvi yashiriladi.

Skrinshotlar (telefon 2340×1080): `docs/v62/telefon-kuzatish-rejimi.png`, `telefon-kuzatish-kamera-almashtirish.png`, `telefon-kuzatish-tablodan-tanlash.png`.

## 2. "Natijalar" — poyga tugaydi
- **"Natijalar" tugmasi** bosilganda poyga shu zahotiyoq tugaydi. Natijalar joriy tartib bo'yicha yakuniy bo'ladi, simulyatsiya to'xtaydi (fonda hech narsa yurmaydi) va ovoz o'chadi.
- **Oddiy poygada** siz marrani kesib o'tgach, ~1,5–3 soniyada poyga tugaydi va natijalar chiqadi. Qolgan mashinalar o'sha paytdagi o'rni bo'yicha tasniflanadi. Natijalar ortida poyga endi davom etmaydi.
- Natijalar oynasidagi "Kuzatish" tugmasi endi chiqmaydi, chunki poyga tugagan.
- Mashina chiqib ketganda (Chiqib ketdi oynasi) poyga ovozsiz davom etadi, toki "Kuzatish", "Qayta" yoki "Menyu" ni tanlaguningizcha. Shu tufayli 40 soniyada olib tashlash va kuzatish ishlashda davom etadi.

Test: `npm run test:v62` (end) — vaqt 45,0 → 45,0 da qotib qoldi, tartib o'zgarmadi, oddiy poyga marradan keyin tugadi.

## 3. O'yindan chiqish — hech narsa fonda qolmaydi
- **"Poygani davom ettirish" olib tashlandi:** 30 soniyalik avtosaqlash, menyudagi "Davom ettirish" kartasi va pauzadan chiqishdagi saqlash endi yo'q. Eski versiyadan qolgan saqlash ham ilova ochilganda o'chiriladi.
- **Android'da ilova fonga o'tganda:**
  - JS taymerlari to'xtaydi (`pauseTimers`);
  - butun ovoz darhol o'chadi: AudioContext to'xtatiladi va ilova qaytganda yana yoqiladi;
  - brauzerda ham sahifa yashirilganda xuddi shunday.
- **Ilova qayta ochilganda** har safar toza boshlanadi: `restoreState` olib tashlandi. Chiqish tugmasi yoki "orqaga" bilan chiqilganda jarayon butunlay yopiladi, xotirada ham qolmaydi.
- **Poyga tugagandan keyin menyuda ovoz eshitilishi:**
  - poyga tugagach yoki chiqib ketgan holatda dvigatellar ham, tribuna shovqini ham o'chadi (tribuna shovqini avval pauza va tugash paytida ham yangrab turardi);
  - menyuga chiqqanda sahna yopiladi;
  - ilova fonga o'tganda ovoz o'chiriladi.

## 4. Asosiy menyu telefonda — 1920×1080 PC ko'rinishida
- Telefonda menyu, sozlash va boshqa oynalar endi 1000 px balandlikdagi PC maketida chiziladi va ekranga kichraytiriladi. Kenglik telefon ekrani shakliga qarab olinadi.
- Natijada 3 ustunli kompyuter ko'rinishi chiqadi, hamma narsa yonma-yon va bir ekranda ko'rinadi, pastga aylantirish shart emas.
- Poyganing o'zida telefonning odatiy o'lchami qoladi, shuning uchun boshqaruv tugmalari barmoqqa mos bo'lib qoladi.
- 1080 emas, 1000 px balandlik tanlandi: 6–7 dyuymli telefonda yozuvlar o'qiladigan bo'lib qolishi uchun. Kerak bo'lsa 1080 ga o'zgartirish bitta raqam.

Skrinshot: `docs/v62/telefon-asosiy-menyu-pc-masshtab.png`.

## 5. Front wing — 2- va 3-qatorlar orasidagi tirqish yopildi
**Sabab:** to'g'ri yo'l rejimida (2026 aktiv aero) old qanotning ikkala yuqori elementi tekisroq holatga buriladi. 2-qator (`fw_flap1`) o'z oldingi qirrasi atrofida 10° burilgan, 3-qator (`fw_flap2`) esa o'z o'qida turib 15° burilgan. Natijada 2-qatorning orqa qirrasi pastga tushib, ular orasida ~2–3 sm tirqish ochilib qolardi. Bu sizning burun kamerasidagi rasmingizda ko'ringan.

**Tuzatish:** 3-qator endi 2-qatorga "osilgan". Uning sharniri 2-qator bilan birga harakatlanadi, shuning uchun burilganda ham elementlar orasidagi tirqish yopiq qoladi.

Skrinshotlar: `docs/v62/front-wing-oldin-*.png` va `front-wing-keyin-*.png` (to'g'ri yo'l rejimi).

## 6. Safety car — poyga chizig'i bo'yicha
- SC endi oldinga qarab (tezlik × 0,35 s) poyga chizig'iga intiladi. Avval chiziqdan ~1 s orqada qolib, kesib o'tayotgandek ko'rinardi.
- Test: lazurit va chimgan'da chiziqdan o'rtacha og'ish 0,27 m.
- **Xavfsizlik:** SC endi chiziq bo'ylab burilishda dumini buradi, shuning uchun mashinalar undan uzoqroq yuradi:
  - navbatdagi birinchi mashina SC dan 26 m masofa saqlaydi (boshqalar o'zaro 16 m);
  - "quvib o'tish taqiqlangan" holatida SC ning orqasida mashina uzunligi + 18 m masofa saqlanadi;
  - SC pitga kirayotgan paytda pitga kirayotgan mashina uni yo'lidagi to'siq deb biladi va undan 25 m orqada yuradi.

  Bu o'zgarishlarsiz rc-test'da moonlit va neonbay'da SC ga tegish (DSQ) holatlari chiqqan edi.

## 7. SC paytida shinani isitish uchun zig-zag
- SC ortida faqat shinasi sovib ketayotgan mashinalar (harorati ish oralig'ining pastki chegarasi + 6 °C dan past) to'g'ri yo'lda yumshoq chayqaladi: ±1,1 m, ~2,6 s davr bilan. Shinasi issiq mashinalar to'g'ri yuradi.
- Yonida yoki 9 m oldinda boshqa mashina bo'lsa, zig-zag qilmaydi.
- Trassa chetidan kamida 2,4 m ichkarida qoladi, chunki ko'cha trassalarida devor bor.
- **Test (lazurit):**
  - shinasi soviyotgan 10 ta mashina, to'g'ri yo'lda tekshirilgan 8 tasining hammasi zig-zag qildi;
  - shinasi issiq 9 ta mashinadan hech biri zig-zag qilmadi;
  - navbatda to'qnashuv bo'lmadi.
- Chimgan'da shinalar issiq bo'lib qoldi, shuning uchun zig-zag deyarli bo'lmadi — bu to'g'ri xatti-harakat.

## 8. Ayrim telefonlarda qora ekran (Vivo Y29)
Telefonni qo'lda sinab ko'ra olmadim, shuning uchun aniq sababi noma'lum. Belgilar — ovoz bor, poyga yuryapti, rasm yo'q — ikki holatga to'g'ri keladi:
- **(a) WebGL konteksti yo'qolgan:** GPU drayveri qayta ishga tushgan yoki xotira qaytarib olingan;
- **(b) kadr chizilmayapti:** har kadrda biror xato rasm chizishdan oldin to'xtatyapti, simulyatsiya esa undan oldin ishlab ulguradi.

Ikkalasiga ham himoya qo'shildi (`src/game/gfxGuard.ts`):
- **Kontekst yo'qolsa:** poyga pauza qilinadi. Kontekst qaytsa, sahna qayta quriladi. 3 soniyada qaytmasa, sahna bir pog'ona past grafikada (High → Medium → Low) qaytadan quriladi.
- **Kadr chizilmasa:** 60 ta kadr ketma-ket chizilmasa va kamida 3 s o'tsa, grafika bir pog'ona pasayadi.
- **Rasm butunlay qora bo'lsa:** birinchi 30 soniyada har 2 soniyada ekrandagi 9 ta nuqta tekshiriladi. 3 marta ketma-ket hammasi qop-qora chiqsa, grafika bir pog'ona pasayadi.
- **Low da ham ishlamasa:** "Rasm chizilmayapti" oynasi chiqadi. Unda xato matni ko'rsatiladi hamda "Qayta urinish" va "Menyu" tugmalari bor.
- **Xatolar jurnali:** barcha ushlanmagan xatolar saqlanadi (oxirgi 10 tasi, qayta ishga tushirilganda ham qoladi). Ular **Sozlamalar → Xatolar jurnali** bo'limida ko'rinadi.

**Brauzer testi:** tungi Oydin ko'rfaz poygasida (Medium) WebGL konteksti ataylab o'chirildi. Grafika Low ga o'tdi, sahna qayta qurildi va poyga davom etdi (`docs/v62/grafika-kontekst-yoqolgandan-keyin-tiklandi.png`). Oddiy tungi poygada 25 s davomida noto'g'ri ishga tushish bo'lmadi.

**Iltimos:** Vivo Y29 da v62 ni o'rnatib, poygani ochib ko'ring. Agar yana muammo bo'lsa, ekrandagi xabar yoki Sozlamalar → Xatolar jurnali skrinshotini yuboring — aniq sababni o'shandan topaman.

## 9. Testlar
| Test | Natija |
|---|---|
| test:v62 (zig-zag, SC chizig'i, poyga tugashi) | Hammasi OK |
| rc-test (8 trassa × sariq / VSC / SC) | 168 OK, Hammasi OK |
| test:v61 (sc, dsq, clear, telem, audio, pit — 9 trassa) | Hammasi OK |
| test:lights, pit, start, controls, v59, sc-model, session, race | Hammasi OK |
| Brauzer (telefon emulyatsiyasi 780×360 @3x) | menyu PC masshtabda, kuzatish, tablodan tanlash, Natijalar → poyga to'xtadi |
| Brauzer (WebGL kontekst yo'qotish) | Low ga o'tdi, tiklandi |
| tsc | xatosiz |

## 10. Fayllar
- `VektorGP-v62.apk` — versionCode 18, 2.7-v62.
- `vektor-gp-v62.zip` — loyiha, ichida `ishga_tushirish.bat` bor.
