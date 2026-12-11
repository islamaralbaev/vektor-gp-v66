# Vektor GP v41 — g‘ildirak va tormoz fizikasi

Asos — v41 Optimized LAN. Ishga tushirish uchun `ishga_tushirish.bat` faylidan foydalaning.

- `src/physics/carPhysics.ts`, `driveCar`: faol rul buyrug‘i to‘rtta g‘ildirak uchun alohida saqlanadi, orqada doim nol. Statik toe yo‘lga nisbatan g‘ildirak burchagiga qo‘shiladi. Slip esa kontakt nuqtasining harakat yo‘nalishidan alohida hisoblanadi.
- `src/game/DriveScene.tsx`, `src/cars/carModel.ts`, `src/cars/wheels.ts`: local 3D g‘ildirak pivotiga fizik yo‘nalish va shinaning hisoblangan burchak tezligi uzatiladi. Ilgari orqa pivot fizikadagi ±0,25° statik toe’ni chizmas edi. Protektorning kuch va sirpanishga javoban deformatsiyasi pivot burchagidan alohida ishlaydi. `src/ui/CarBuilder.tsx` garaj animatsiyasi ham yangi maydon nomidan foydalanadi.
- `ackermannAngles`, `src/physics/setup.ts`, `src/i18n/strings.ts`: wheelbase va oldingi track width asosidagi mavjud hisobning musbat qismi saqlandi. Setup’da −75…100% ishlaydi. Manfiyda ichki burchak tashqi burchakdan kichik, nolda parallel. −100% alohida setup ta’siri testidagi ±8% chegaradan oshganligi uchun −75% tanlandi. Standart +40% va saqlangan 0…100% qiymatlar o‘z ma’nosini saqlaydi.
- `driveCar`: tormoz kuchining ishorasi oldin butun bolidning oldinga tezligiga bog‘liq edi. Bolid aylanganda bir tomondagi kontakt nuqtalari orqaga ketayotgan bo‘lsa ham barcha g‘ildiraklarga bir xil ishora berilardi. Endi xizmat tormozi har bir kontaktning uzunlamasiga harakatiga qarshi ishlaydi va nol tezlik yaqinida uzluksiz pasayadi. Orqaga tormozlashdagi longitudinal slip ishorasi ham tuzatildi. Orqa uzatmaga avtomatik o‘tish yonlama tezlik va yaw bo‘yicha ham bolidning to‘xtaganini tekshiradi.
- `driveCar`: ABS oldingi qadamdagi har bir shinaning lateral kuchi asosida o‘sha shinaning bo‘sh gripini baholaydi. Ilgari ikkala shina uchun o‘q bo‘yicha o‘rtacha ishlatilardi. Brake bias, weight transfer, combined slip, differensial va mavjud MGU-K modeli saqlandi. Yangi yaw damping qo‘shilmadi.
- `src/ui/TyreDebug.tsx`, `src/ui/styles.css`: 15 Hz panelga faol rul va statik toe, slip (°), ω (rad/s), longitudinal slip (%), Fy va Fx (N) qo‘shildi. Umumiy qatorda tezlik, yaw, rul/tormoz inputi va ABS cheklovidan keyingi xizmat tormozining old/orqa talab ulushi bor. Bu ulush engine braking’ni hisoblamaydi. Oq strelka g‘ildirakning yo‘nalishi, qizil strelka kontakt harakati. G‘ildirak yonidagi oldingi 3–5° soni slip angle, faol rul burchagi emas. ω va slip ratio shina modelining baholari.

## Eski / yangi avtomatik natijalar

Tekis poligonda shikastlanmagan bolid va standart setup bilan, ikkala versiyada ham bu sinovda o‘z-o‘zidan yon tortish takrorlanmadi.

| BOSHLANG‘ICH TEZLIK | MASOFA ESKI → YANGI, ABS + RAPIER | MASOFA ESKI → YANGI, ABS O‘CHIQ |
| --- | ---: | ---: |
| 50 km/h | 3,318 → 3,322 m | 3,705 → 3,709 m |
| 100 km/h | 12,563 → 12,566 m | 14,077 → 14,081 m |
| 200 km/h | 41,731 → 41,736 m | 44,899 → 44,904 m |

Har uch tezlikda maksimal yaw 0 rad/s, chap/o‘ng Fx farqi 0 N, lateral og‘ish sonli yaxlitlash doirasida. Old o‘q yukining tormozda ortishi ham tekshirildi.

| Holat | Eski | Yangi |
| --- | --- | --- |
| Yonlama siljishda tormoz | Orqa uzatmaga o‘tgan | Uzatma saqlangan |
| Aylanayotgan bolidda Fx (FL, FR, RL, RR) | −2790, −2790, −2020, −2020 N | +2790, −2790, +2020, −2020 N |
| Orqaga yurib tormozlashda old shina slip | +97,7% | −97,7% |
| −75% anti-Ackermann, ichki/tashqi, bitta kirish burchagida | 11,459° / 11,459° | 10,581° / 11,459° |
| 150 km/h kirish, 25% / 85% tormoz, ABS o‘chiq | Maks. kuzov slipi 0,92° / 2,30° | 0,92° / 2,30° |
| 40% old bias bilan keskin tormoz, ABS o‘chiq | Spin | Spin |

Joyida chap/o‘ng steering, 45 va 200 km/h burilish, tormozlanayotgan chap/o‘ng holatlarda yaw va shina kuchlari simmetriyasi tekshirildi. Bir xil 120 fizik qadam 30, 60 va 144 FPS’ni taqlid qilgan jadvalda bir xil pozitsiya va tezlik berdi. Bu render benchmark emas. Avtomatik test: `npm run test:stability-physics`. Mavjud test: `npm run test:physics`.

## Laptopda tekshirish

Debug sozlamasidan Balon fizikasi panelini yoqing. Joyida va haydashda RL/RR faol rul qiymati 0° qolishini, slip va toe o‘z ustunlarida turishini tekshiring. Shikastlanmagan bolid bilan tekis joyda 50/100/200 km/h’dan tormozlang. Keyin har ikki tomonga burilib, yengil va kuchli tormozni alohida sinang. Tortish faqat ma’lum joyda takrorlansa, trassa va uchastka, ABS holati, brake bias va to‘rtta Fy/Fx’ni qayd eting. Trassa qiyaligi, shina ostidagi sirt yoki shikastlanish simmetrik poligondan farq qilishi mumkin. Bu muhitda interaktiv haydash va haqiqiy GPU/FPS o‘lchovi bajarilmadi.
