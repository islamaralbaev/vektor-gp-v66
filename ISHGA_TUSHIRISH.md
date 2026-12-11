# Vektor GP — production va LAN

Ushbu yangilanish suhbatdagi v41 optimallashtirilgan arxiviga asoslangan. Kompyuteringizda keyin qo‘shilgan local trek yoki boshqa fayllar bu arxivga avtomatik kirmaydi. ZIP’ni yangi papkaga oching.

## Windows’da ochish

1. Node.js 22 yoki yangirog‘i o‘rnatilgan bo‘lsin.
2. `ishga_tushirish.bat` faylini bosing. Birinchi safar paketlar o‘rnatiladi. Har ochishda production versiya qayta yig‘iladi, keyin server boshlanadi.
3. Chrome server tayyor bo‘lgandan keyin ochiladi. Terminalni ochiq qoldiring.
   Vite orqali mahalliy sinov uchun alohida `ishga_tushirish_5173.bat` faylidan foydalaning.

`OPTIMALLASHTIRILGAN_START.bat` va `oqituvchi_server.bat` ham shu asosiy faylni chaqiradi. Development serverdan o‘ynashdagi farq shu tariqa olib tashlandi.

Chrome `--force-high-performance-gpu` parametri va `%LOCALAPPDATA%\VektorGP\Chrome` alohida doimiy profili bilan ochiladi. Bu avval ochilgan AMD Chrome jarayoniga ulanib qolishni oldini oladi. Yangi profilda avvalgi Chrome hisoblari va o‘yin saqlovlari avtomatik ko‘chmaydi. RTX 3050 ishlayotganini `chrome://gpu` → `GL_RENDERER` orqali tekshiring. Parametr GPU tanlashni so‘raydi, barcha qurilmalarda natija kafolatlanmaydi.

Chrome topilmasa terminalda manzil chiqadi. Uni o‘zingiz brauzerda oching. O‘yinni `index.html` faylini ikki marta bosib ochmang.

## Bir xil Wi-Fi’da ikki qurilma

1. Ikkala qurilma bitta mahalliy tarmoqqa ulansin.
2. Faqat asosiy kompyuterda BAT faylini ishga tushiring.
3. Terminalda `http://192.168.x.x:3000` kabi LAN manzil chiqadi. Ikkinchi qurilmada shu manzilni oching. `localhost` faqat server kompyuterining o‘ziga tegishli.
4. Asosiy kompyuterda Multiplayer → Ulanish → Xona yaratish. Trassa va aylana sonini tanlang.
5. Ikkinchi qurilmada Multiplayer → Ulanish → xona kodini kiriting → Qo‘shilish → Tayyor.
6. Xona egasi poygani boshlaydi.

Serverning o‘zi bergan sahifadan kirilganda multiplayer manzili shu server va portdan olinadi. Eski saqlangan manzil uni bosib ketmaydi. Ikkinchi qurilmaga Node.js o‘rnatish yoki ZIP’ni nusxalash shart emas.

Agar sahifa ochilmasa, asosiy kompyuterda Windows Firewall so‘raganda Node.js uchun Private network ruxsatini bering. Firewall’ni to‘liq o‘chirmang. Guest Wi-Fi yoki routerdagi client isolation qurilmalar orasidagi ulanishni to‘sishi mumkin. Bir nechta LAN manzil chiqsa, Wi-Fi/Ethernet adapteringizga tegishlisini tanlang. Manzil aniqlanmasa Windows’da `ipconfig` orqali IPv4 manzilni toping.

Port band bo‘lsa, oldingi server terminalini yoping. Yoki CMD’da `set PORT=3001` deb, keyin BAT faylini ishga tushiring. Boshqa qurilma ham terminalda ko‘rsatilgan yangi portdan foydalansin.

## Tuzatilgan qismlar

- Uchala BAT bitta production build + HTTP/WebSocket server tartibidan foydalanadi. Eskirgan `dist` bilan ishga tushmaydi.
- Brauzer server tinglashni boshlagandan keyin ochiladi.
- Mavjud GPU tanlash yechimi alohida doimiy Chrome profiliga qo‘llandi.
- Tarmoq uzilganda birinchi qayta ulanish ham muvaffaqiyatsiz bo‘lsa, keyingi urinishlar davom etadi. Chiqish bu urinishlarni bekor qiladi.
- Custom trassadan oddiy trassaga o‘tganda eski trassa ma’lumoti tozalanadi.
- Xonadan ketgan masofaviy bolidning Rapier kollayderi ham olib tashlanadi.
- Xona egasi ketganda to‘xtatilgan AI bolidlari boshqa mijozlarga bildiriladi.
- Start chizig‘idan orqaga o‘tishda masofaviy bolid interpolatsiyasi aylananing qisqa tomonini tanlaydi.
- Port bandligi aniq ko‘rsatiladi. LAN adapterlarini aniqlash xatosi serverni yiqitmaydi.
- Yetishmayotgan asset uchun HTML o‘rniga 404, noto‘g‘ri URL uchun 400 qaytadi.

## Tekshiruvlar

`npm run build` — TypeScript va production build.

`npm run test:lan` — haqiqiy Node HTTP/WebSocket serveri va ikkita alohida NetClient bilan avtomatik integratsiya testi. Production sahifa va JS, o‘zgartirilgan port, xona yaratish/kirish, tayyorlik, start vaqti, ikki yo‘nalishda bolid koordinatalari uzatilishi, muvaffaqiyatsiz birinchi qayta ulanishdan tiklanish, host almashishi va chiqishda retry bekor qilinishi tekshiriladi. Alohida boshqariladigan session testi aylana/yaw interpolatsiyasi va kollayder olib tashlanishini tekshiradi.

Windows BAT va Chrome avtomatik ochilishi haqiqiy Windows’da bajarilmadi. Ikki jismoniy qurilmadagi Wi-Fi, GPU/FPS, ekranlarda bolid harakatining silliqligi bu muhitda tekshirilmadi. Siz ikkala qurilmada poyga boshlash, bir-biringizni ko‘rish, qisqa uzilishdan qayta ulanish va xonadan chiqishni tekshiring. FPS uchun F3 ni bosing.
