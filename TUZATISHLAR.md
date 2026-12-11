# Vektor GP v41 — barqarorlik tuzatishlari

## Ishga tushirish (Windows)
1. ZIP faylni yangi papkaga to‘liq oching.
2. Node.js 22 yoki yangirog‘i o‘rnatilgan bo‘lishi kerak.
3. `OPTIMALLASHTIRILGAN_START.bat` faylini ikki marta bosing.
4. Birinchi safar paketlar yuklanadi va o‘yin yig‘iladi. Internet kerak bo‘ladi.
5. Terminal ochiq tursin. O‘yin brauzerda avtomatik ochiladi; ochilmasa terminaldagi Local manzilini kiriting.

LAN yangilanishidan keyingi asosiy yo‘l: `ishga_tushirish.bat`. Qo‘lda: `npm ci`, `npm run build`, `node server/index.mjs --open`. Batafsil: `ISHGA_TUSHIRISH.md`.
Bu variant tayyor yig‘ilgan kodni ishlatadi. `index.html` ni ikki marta bosib ochmang.
Android uchun kod tuzatishlari qo‘shilgan, lekin yangi APK yig‘ilmagan: `npm run android:sync` orqali yangilang.

## Nima tuzatildi
- Debris ring-buferida muddati tugagan bo‘laklarning eski matritsalari qolib ketardi. Endi ular yashiriladi.
- Debris rang buferi birinchi zarbada yaratilardi. Endi yuklash bosqichida tayyorlanadi, shunda birinchi zarba shader variantini o‘zgartirmaydi.
- Uchqun va chang uchun faqat faol zarrachalar chiziladi; bo‘sh effekt buferlari har kadrda GPUga yuborilmaydi.
- Changga yumshoq alpha tekstura qo‘shildi. Tutunning kamera yaqinidagi o‘lchami 96 piksel bilan cheklandi.
- Reset/teleport yoki masofadan qaytishda g‘ildirak izlari bir-biriga ulanib, ulkan qora tekislik yaratishi oldi olindi (8 metrdan katta oraliqda iz uziladi).
- Effektlar sahnadan chiqarilganda o‘z GPU geometriyalari va materiallarini bo‘shatadi. Umumiy tutun teksturasi saqlanadi.
- Renderer ishlamay turganda ham shikastlanish effektlari navbati 8 hodisadan oshmaydi. Fizik shikastlanish hisoblash davom etadi.
- Zarba tovushlari kamida 0.1 soniya oralig‘ida boshlanadi; faol qisqa tovushlar soni 16 bilan chegaralandi. Tugagan tovush tugunlari uziladi.
- O‘yindan chiqishda uzluksiz shovqin manbalari, LFO va echo feedback ulanishlari ham to‘xtatiladi/tozalanadi.
- Ko‘zgu tasviri yozilayotganda o‘sha tekstura tushirilgan oynalar chizilmaydi. Bu WebGL framebuffer feedback holatini bartaraf etadi. Pre-warm ham shu qoida bilan ishlaydi.

## Tekshiruvlar
- TypeScript tekshiruvi va production build muvaffaqiyatli o‘tdi.
- To‘qnashuv geometriyasi sinovi: 6 protsedurali trassa o‘tdi. Marina Bay pit yo‘lagida 1 ta devordan o‘tish holati topildi; bu testning barcha manba fayllari asl ZIP bilan baytma-bayt bir xil. Ushbu alohida kollayder muammosi tuzatilmadi. Test uchun oldin `npm run measure:colliders`, so‘ng `npm run test:collision` ishlating.
- `npm run test:physics`: fizika testlari muvaffaqiyatli o‘tdi.
- `npm run test:stability`: haqiqiy Three.js CPU buferlari bilan >10 daqiqalik taqlidiy takroriy zarbalar; 100 000 renderer-siz zarbada cheklangan navbat; teleportdan so‘ng izlarning uzilishi.
- Mock Web Audio bilan 3 × 10 daqiqa taqlidiy uzluksiz zarbalar: faol ovozlar chegarasi va chiqishda manbalarning to‘xtashi.
- Ko‘zgu pre-warm tekshiruvi: framebuffer feedbackdan himoya va render xatosidan keyin holatni tiklash.

Bu sinovlar real GPU bilan 10–15 daqiqa o‘ynashning o‘rnini bosmaydi. Foydalanuvchidagi grafik buzilish shu muammolardan kelgan bo‘lishi mumkin, lekin uning aniq sababi ushbu muhitda qayta kuzatilmadi. FPS o‘sishi o‘lchanmagan.

## O‘zingiz tekshirish
Avvalgi trassa va grafik sozlamalarida 15 daqiqa haydang; devorga va boshqa bolidga bir necha marta uriling. Reset, pauza, menyuga qaytish va yangi poygani boshlashni ham tekshiring. Ko‘zgular yoqilgan bo‘lsa, cockpit/tcam rejimlarini sinang.
Muammo qolsa, trassa nomi, grafik sozlama, kamera rejimi va qisqa video yoki skrinshot sababni ajratishga yordam beradi. Brauzer konsolida `vgpPerf.report()` mavjud.
