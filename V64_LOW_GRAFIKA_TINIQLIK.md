# Vektor GP v64 — Low grafika endi xira emas

Versiya: **2.9-v64**, versionCode **20**. APK v63 ustidan o'rnatiladi.

## Sabab
Low grafika 3D sahnani ekranning to'liq o'lchamida emas, kichikroq o'lchamda chizib, keyin ekranga cho'zib berardi. 2340×1080 ekranli telefonda (CSS o'lchami 780×360) bu shunday chiqardi:

| Sozlama ("Tasvir aniqligi") | Avval: Low | Dinamik pasaytirish bilan (avval) | Endi: Low | Eng past chegara (endi) |
|---|---|---|---|---|
| Tiniq (standart) | 975×450 | 780×360 gacha | **1365×630** | 975×450 |
| Avto | 585×270 | ~440×200 gacha | **975×450** | 780×360 |
| Kompyuter, Low | ekranning 0,75 qismi | — | **to'liq o'lcham** | — |

O'yin qotib qolmasligi uchun "dinamik o'lcham" o'lchamni yana pasaytirardi. "Avto" sozlamasida bu ~200p gacha tushardi — siz ko'rgan "144p" holati shu edi.

Low ni yengil qiladigan narsa hech qachon piksellar soni bo'lmagan. Uni soyalarning yo'qligi, uzoqdagi mashinalarning soddalashtirilgan modeli va oddiy materiallar yengil qiladi. Shuning uchun Low endi tiniqroq chiziladi.

## Nima o'zgardi (`src/game/DriveScene.tsx`)
- **Telefonda bir CSS pikselga to'g'ri keladigan haqiqiy piksellar soni** (oldingi → yangi qiymat):
  - Tiniq: Low 1,25 → 1,75; Medium 1,5 → 1,75; High o'zgarmadi (2).
  - Avto: Low 0,75 → 1,25; Medium 1,25 → 1,5; High 1,5 → 1,75.
- **Dinamik o'lchamning pastki chegarasi:** Tiniq'da 1,25 dan, Avto'da 1 dan pastga tushmaydi. Avval 0,75 gacha tushib ketardi.
- **Kompyuterda:** Low endi to'liq o'lchamda chiziladi (avval 0,75 edi).

Juda kuchsiz telefonda kadrlar sekinlashsa, dinamik o'lcham avvalgidek ishga tushadi, lekin faqat yuqoridagi chegaragacha pasayadi.

Skrinshot: `docs/v64/telefon-low-grafika-1365x630.png` (Low, 780×360 @3x, chizish o'lchami 1365×630).
