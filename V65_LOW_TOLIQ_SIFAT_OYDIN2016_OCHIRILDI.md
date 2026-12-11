# Vektor GP v65 — Low grafikada ham to'liq sifatli modellar, "Oydin ko'rfaz — 2016" o'chirildi

Versiya: **3.0-v65**, versionCode **21**. APK v64 ustidan o'rnatiladi. APK hajmi **70 MB → 10,7 MB**.

## 1. Low = Medium bilan bir xil tasvir sifati, faqat "realistik" effektlar o'chiq
| Narsa | Avval Low | Endi Low |
|---|---|---|
| Tasvir o'lchami (v64) | ekrandan kichik, xira | Medium bilan bir xil (telefonda 1,75 px / CSS px) |
| O'yinchining mashinasi | eng sodda model (LOD2) | Medium modeli (LOD1) |
| AI mashinalari (yaqinda) | eng sodda model (LOD2) | Medium modeli (LOD1); uzoqda avvalgidek soddalashadi |
| Garajdagi jamoadosh | LOD2 | LOD1 |
| Safety car | LOD1/LOD2 ("dabdala") | Medium/High dagidek: yaqinda LOD0 (salon bilan), uzoqda LOD1/LOD2 |
| Mashina quruvchi | 0,8 o'lcham, silliqlashsiz | to'liq o'lcham, silliqlash (antialias) yoqilgan |
| Soyalar | yo'q | yo'q |
| Realistik (PBR) materiallar, tungi SC lampasi, tutun | yo'q | yo'q |
| Fizika | bir xil | bir xil — grafika sozlamasi fizikaga ta'sir qilmaydi |

Low da yaqin turgan SC endi ~34 draw call oladi (avval ~5 edi). v61 da qo'yilgan "Low da SC ≤ 20" cheklovidan sifat uchun voz kechildi.

## 2. "Oydin ko'rfaz — 2016" butunlay olib tashlandi
O'chirildi:
- trassa fayli `src/data/tracks/marina_bay.ts`;
- devor fayli `marina_bay.colliders.ts`;
- 3D model `public/models/tracks/marina_bay_named.glb` (59 MB);
- trassalar tartibidagi yozuv;
- serverdagi trassalar ro'yxati (`server/tracks.json`);
- `build:artifact` buyrug'idagi qadam;
- ghost faylidagi maxsus holat;
- test skriptlaridagi havolalar.

"Oydin ko'rfaz 2026" qoladi: u boshqa, kichik binolar modelidan (`moonlit_landmarks.glb`, 3 MB) va umumiy rang sozlamalaridan (`marina_bay.env.ts`) foydalanadi. Mualliflar sahifasidagi model krediti endi shu trassaga tegishli deb yozilgan.

Menyuda oxirgi tanlangan trassa "Oydin ko'rfaz — 2016" bo'lsa, o'yin avtomatik "Oydin ko'rfaz 2026" ni ochadi.

## 3. Testlar
tsc xatosiz; test:controls (endi Oydin ko'rfaz 2026 da), test:session, test:track-upgrades — hammasi OK. Brauzerda Low da SC: yangi model, LOD0.
