# Vektor GP v63 — o'yin ochilmasligi tuzatildi, telefon menyusi, eski Safety car olib tashlandi

Versiya: **2.8-v63**, versionCode **19**. APK avvalgi kalit bilan imzolangan, v62 ustidan o'rnatiladi.

## 1. O'rta va yuqori grafikada o'yin ochilmay qolishi ("Rasm chizilmayapti")
**Sabab — v62 dagi o'zimning xatoim.** Grafika sozlamasi o'zgarganda o'yin eski grafika oynasini (canvas) ataylab yopadi: qo'lda o'zgartirganda ham, avtomatik sifat o'zgarganda ham. Bunda brauzer "WebGL konteksti yo'qoldi" degan signal beradi. v62 dagi qora ekran himoyasi bu signalni haqiqiy nosozlik deb o'ylagan:
- poygani pauza qilgan;
- 3 soniyadan keyin grafikani bir pog'ona pasaytirgan;
- yangi grafika oynasi ochilganda eskisi yana yopilgan va yana signal kelgan.

Shu tarzda Medium → Low → "Rasm chizilmayapti" gacha aylanib qolgan. Skrinshotlaringizdagi takrorlanuvchi yozuvlar aynan shu.

**Tuzatish:** endi faqat ekranda turgan, hozir ishlatilayotgan grafika oynasidan kelgan signal hisobga olinadi. Ataylab yopilgan eski oyna himoyani ishga tushirmaydi.

**Test (brauzer):** poyga davomida grafika Medium → High → Low → Medium → Low ga almashtirildi. Xatolar jurnali bo'sh qoldi, "Rasm chizilmayapti" oynasi chiqmadi, poyga to'xtamadi.

v62 dagi telefon menyusining kompyuter maketi ham olib tashlandi (2-bo'lim). U o'yinni juda katta tasvir o'lchami bilan ochishi mumkin edi, endi bu xavf yo'q.

## 2. Telefon menyusi — kichikroq elementlar, hammasi bir ekranda
v62 da kompyuter (web) ko'rinishini telefonga ko'chirib qo'ygan edim. Bu siz so'ragan narsa emas edi, shuning uchun bekor qilindi. Endi menyu telefonning o'z maketida, faqat elementlari kichraytirilgan:
- rejimlar ikkita ustunda yonma-yon, sarlavha va izohlari kichik;
- jamoa, rang va trassa kartalari ixcham: trassa sxemasi kichikroq, ma'lumotlar bir qatorda, kun vaqti va ob-havo tugmalari yorlig'i bilan bir qatorda;
- hammasi bitta ekranga sig'adi, pastga aylantirish shart emas;
- sig'may qolgan narsa bo'lsa, ustun ozgina avtomatik kichraytiriladi (kamida 55 % gacha);
- poygadagi boshqaruv tugmalari o'zgarmagan.

Skrinshotlar: `docs/v63/telefon-menyu-780x360.png` va `docs/v63/telefon-menyu-891x411.png`.

## 3. Eski Safety car butunlay olib tashlandi
- Qutilardan yasalgan eski kulrang Safety car kodi o'chirildi.
- Low grafikada ham endi yangi yashil model chiqadi, faqat soddalashtirilgan LOD1/LOD2 versiyasi. Yaqindagi SC ~3–5 draw call oladi (cheklov ≤ 20).
- Model biror sabab bilan yuklanmasa, SC umuman chizilmaydi — eski model o'rniga chiqmaydi.

Skrinshot: `docs/v63/low-grafika-yangi-safety-car.png`.

## 4. Testlar
| Test | Natija |
|---|---|
| tsc | xatosiz |
| test:v62 (end), session, lights, sc-model | Hammasi OK |
| Brauzer: poyga paytida grafikani 4 marta almashtirish | xato yo'q, pauza yo'q |
| Brauzer: Low da SC | yangi model (LOD1), ~3–5 draw call |
| Telefon emulyatsiyasi (780×360 va 891×411, @3x): menyu | hammasi bir ekranda |

## 5. Fayllar
- `VektorGP-v63.apk` — versionCode 19, 2.8-v63.
- `vektor-gp-v63.zip` — loyiha, ichida `ishga_tushirish.bat` bor.
