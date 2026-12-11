# Vektor GP v59.1 — Safety car harakati tuzatildi

Versiya: 2.4.1-v59.1 (versionCode 15). Diagnostika: `scripts/diag/scmove.ts` (SC ning har 1/60 s dagi joyi, burni, tezlanishi).

## Topilgan xatolar
| Xato | Nima ko'rinardi | Sababi |
|---|---|---|
| Sakrab yurish | SC silliq emas, "tortilib-tortilib" yurardi | Joyi trassa nuqtalariga (har 2 m) yopishtirilgan edi: ko'p kadrlar joyida turib, keyin 2 m sakrardi |
| Yonboshlab siljish | Burni harakat yo'nalishiga qaramasdi | Burni trassa o'qi bo'ylab, yo'lak almashtirish hisobga olinmasdi; turgan joyida trassa bo'ylab yonga siljirdi |
| Keskin tormoz/tezlanish | Burilishga to'liq tezlikda kirib, burilish ichida keskin to'xtardi | Faqat turgan joyidagi tezlik hisobga olinardi (oldinga qaramasdi); tezlanish bir qadamda +5 dan −9 m/s² ga o'tardi |
| Kechikib chizilishi | SC haqiqiy joyidan 3–14 m orqada chizilardi (×4 kuzatishda ko'proq) | Ekranda eng oxirgi joyiga "yetib olish" bilan silliqlanardi |
| Oydin ko'rfaz shpilkasi | SC ~4 km/soatda sudralardi | Poyga chizig'i ma'lumotida bir necha metr 2 m/s tezlik (egrilik xatosi) |

## Tuzatildi
* Joyi nuqtalar orasida interpolyatsiya qilinadi, burni o'z yo'li bo'ylab (oldinga 2,5 m), burilish tezligi ≤ 100°/s.
* Yo'lak almashtirish oldinga tezlikning 1/4 qismidan tez emas; pit chiqishida kutganda allaqachon pit tomonida turadi.
* Tezlik oldingi 160 m ga qarab: burilishdan oldin 6 m/s² bilan tormozlaydi; tezlanish o'zgarishi ≤ 12 m/s³ (silliq). Eng past tezlik 10 m/s.
* Ekranda ham boshqa mashinalardek ikki qadam orasida chiziladi (kechikish yo'q); tormozda burni biroz pastga tushadi.

## Natija (Lazurit / Chorsu / Oydin ko'rfaz — 2026)
| O'lchov | Oldin | Keyin |
|---|---|---|
| Qadam uzunligi / kutilgan (p5 … p95) | 0,00 … 5,5 (sakrash) | 0,91 … 1,04 |
| Burun ↔ harakat yo'nalishi, o'rtacha | 90° | 0,1–0,3° |
| Burun ↔ harakat yo'nalishi, p95 | 90° | 2,5–3,7° |
| Burilish tezligi, eng ko'pi | 421–3 659 °/s | 100 °/s |
| Ryvok (tezlanish o'zgarishi), eng ko'pi | 680–760 m/s³ | 12 m/s³ |

Sinov: rc-test SC (9 trassa) — hammasi OK, navbat yig'iladi, restart, taqiqlangan quvib o'tish 0, uzatma cheklovi buzilmagan.

Eslatma: Oydin ko'rfaz — 2026 shpilkasida (s ≈ 3002) va Alp Halqasida (s ≈ 1400) poyga chizig'i tezligi juda past —
ma'lumotdagi egrilik xatosi. SC uchun chetlab o'tildi; trassa chizig'ining o'zini keyin tuzatish kerak (Alp Halqasiga tegilmadi).
