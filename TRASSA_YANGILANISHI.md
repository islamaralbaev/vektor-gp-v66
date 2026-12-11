# Vektor GP v41 — trassalar yangilanishi

ZIP’ni yangi papkaga ochib, `ishga_tushirish.bat` faylini ishga tushiring. Bu v41 LAN + fizika arxivining davomidir.

| Trassa ID | Asfalt enidagi o‘zgarish | Pit chiqishi | Kerblar |
| --- | --- | --- | --- |
| lazurit — Port Lazurit | +1 m | +50 m | Kirish, apex, chiqish. Qo‘shimcha baland strip ~338 m |
| chimgan — Chimgan Hills | +1 m | +50 m | Kirish, apex, chiqish. Blind Crest atrofidagi istisno saqlandi |
| neonbay — Neon Bay | +1 m | +50 m | Kirish, apex, chiqish. Qo‘shimcha baland strip ~476 m |
| greenwood — Greenwood Forest | +1 m | +50 m | Kirish, apex, chiqish. Qo‘shimcha baland strip ~4 647 m |
| shamolgoh — Shamolgoh Ring | +1 m | +50 m | Kirish, apex, chiqish |
| chorsu — Chorsu Grand Circuit | 0 m | +50 m | Kirish, apex, chiqish. Qo‘shimcha baland strip ~894 m |
| marina_bay — Oydin ko‘rfaz 2016 | Eski GLB va yo‘l | Eski pit | Eski kerblar |
| moonlit_2026 — Oydin ko‘rfaz 2026 | Alohida 13 m yo‘l | Alohida 340 m pit | Shu variantning oddiy kerblari |

Mahalliy Spa va Baku City arxivda yo‘q. Kengayish, pit va kerb o‘zgarishlari oltita ko‘rsatilgan trek faylida alohida yoqiladi. O‘yin custom treklariga bu sozlama avtomatik berilmaydi. Yangi papkada o‘ynayotgan bo‘lsangiz, oldingi custom treklar joriy Chrome profili va sayt manzilida saqlanadi.

## Asfalt, kerblar va pit

- Avval ko‘rinadigan asfalt yelkasi yo‘l tashqarisidagi o‘t, qum yoki shag‘al gripini olardi. Endi fizik sirt g‘ildirakning alohida kontakt nuqtasida tekshiriladi. Oq bo‘yoq, asfalt yelkasi, kerb va undan naridagi run-off alohida. Track limits oq chiziqqa bog‘liq.
- Pit qo‘shilishining eni va sirt chegarasi bitta kesimdan olinadi. Asfalt uchi asta-sekin asosiy yo‘lga qo‘shiladi. Pit yo‘li uzaygan bo‘lsa ham limiter chizig‘i va garaj joylari ko‘chirilmagan. AI faqat limiter chizig‘idan keyin bosqichma-bosqich tezlashadi.
- Past kerblar tasmali va g‘adir-budir teksturali. Kerb balandligi yo‘l ustidan 22 mm gacha ko‘tariladi. Balandroq strip faqat sekin burilish chetida, regular kerbdan narida, devor va racing line’dan bo‘sh asfalt maydon ajralgan joyda qo‘shiladi. U taxminan 8 m uzun, 0,55 m enli va 50 mm baland. Fizikasi qo‘shimcha kichik tebranish va grip orqali ishlaydi.
- `src/tracks/buildTrack.ts` sirt, kerb, pit, kollayderlar va racing line uchun umumiy geometriyani beradi. `src/tracks/trackGeometry.ts`, `TrackScene.tsx`, `textures.ts` shu geometriyani chizadi. `carPhysics.ts` sirtni g‘ildirak bo‘yicha o‘qiydi. AI va pit logikasi `src/ai/driver.ts` va `src/game/pit.ts`da.

## Oydin ko‘rfaz

Birinchi rasm eski aylanmadagi tribuna oldi zigzagini aniqlash uchun, ikkinchisi esa yangi yo‘l, raqamlar va aero zonalarini chizish uchun ishlatildi. Eski GLB arxivda allaqachon o‘z 19 ta burilishini raqamlagan, shuning uchun yangi raqamlarga mexanik ko‘chirilmadi. 2016 va 2026 o‘yindagi variant nomlari. Ular tarixiy trassaning geodezik nusxasi degan da’vo yo‘q.

- 2016 varianti eski `marina_bay` ID, geometriya va rekordlarini saqlaydi. Ghost hashida yangi nom eski nomga moslashtiriladi.
- 2026 varianti `moonlit_2026` ID, 4 835,82 m uzunlik, 19 burilish, 3 sektor va alohida rekordlarga ega. Trassa, pit va kollayderlar yangi markaziy chiziqdan quriladi. Rasm asosida balandlik aniqlanmagani uchun yangi yo‘l tekis platforma ustida.
- Eski GLB yo‘li, uning bo‘yoqlari va devorlari 2026 sahnasiga yuklanmaydi. Yangi sahna uchun ajratilgan GLB faqat yo‘lga yaqinlashmaydigan bino, ko‘prik, charxpalak va tribuna kabi 20 ta obyektni saqlaydi. Ajratishda foydalanilmaydigan resurslar tozalandi, bir xil resurslar birlashtirildi. Eski GLB 59,5 MB, yangi scenery GLB 3,18 MB. Bu fayl hajmlari, FPS o‘lchovi emas.
- Sozlamalar `src/data/tracks/marina_bay.ts` va `moonlit_2026.ts`da. `src/tracks/model/ModelTrackScene.tsx` eski GLB ustida faqat zarur racing overlay geometriyasini yaratadi. `scripts/track-measure/moonlit-landmarks.mjs` scenery GLB’ni qayta ajratadi. Minimap `shots/oydin-korfaz-2026-minimap.png` faylida.

| Aero | Taxminiy start → end, aylana boshidan |
| --- | ---: |
| T5 → T7 | 1 078 → 1 736 m |
| T13 → T14 | 3 082 → 3 472 m |
| T14 → T16 | 3 618 → 4 214 m |
| T19 → T1 | 4 780 → 86 m, start/finish orqali |

## Sinovlar

- `npm run build`, `npm run test:physics` va `npm run test:lan` o‘tdi.
- `npm run test:track-upgrades` kenglik, eski limiter koordinatalari, pit chiqishi yuzasi, yelka va kerbning ikki tomondagi ko‘rinadigan geometriyasini tekshiradi. Oltita trekning har birida pit chiqishidan 48 ta sirt/mesh namunasi tekshirildi. Yangi Oydinda 19 burilish, sektorlar, kollayder masofasi, to‘rtta zona va start/finishdan o‘tuvchi zona tekshirildi.
- `npm run test:pit -- lazurit,chimgan,neonbay,greenwood,shamolgoh,chorsu,marina_bay,moonlit_2026` sinovida AI barcha sakkizta variantda uch aylanani yakunlab, pitga kirib chiqdi.
- `npm run test:aero -- --track=moonlit_2026`: AI uch aylana davomida to‘rtala zonadan foydalandi. Erta yopilishlar tormoz bilan bog‘liq. T19 → T1 zona start chizig‘idan o‘tib, yakun chizig‘ida yopildi.

Laptopda tekshirish: Oydin 2026’da chiroq va tribuna ko‘rinishini, Chorsu yoki Lazuritda oq chiziq chetidagi gripni va pitdan asosiy yo‘lga chiqishni sinang. Bu muhitda interaktiv haydash, haqiqiy ikki qurilma yoki GPU/FPS sinovi bajarilmadi.
