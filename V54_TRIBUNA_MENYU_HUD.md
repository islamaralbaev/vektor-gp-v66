# Vektor GP v54 — eski ovoz, to'g'ri yo'llarda tribunalar, sozlamalar bo'limlari, toza HUD

1. **Ovoz**: v53/v53.1 dagi yangi dvigatel ovozlari olib tashlandi — dvigatel yana v52 dagi ovoz.
   Raqib mashinalar ham shu eski tovushda (yaqinlashganda baland, chap/o'ng tomondan); tribuna yonida olomon
   va start chiroqlari signali qoldi.
2. **Uzun to'g'ri yo'llarda tribunalar**: har trassaning eng uzun 3 ta to'g'ri yo'li va OVERTAKE (harakatlanuvchi qanot)
   zonalari bo'ylab 130 m lik bo'laklarda (oralig'i 16 m) jami 600–900 m gacha tribuna; joy bo'lmasa — qarama-qarshi
   tomonga; daraxtlar va uylar tribuna joyidan suriladi. Masalan Chorsu v2: 2 → 16 tribuna (uzun to'g'ri yo'lda
   ~900 m). Lazurit va Greenwood'da uzun to'g'ri yo'l yo'q — u yerda qisqa to'g'rilarga bittadan.
   Hech biri trassa, pit yoki binolar bilan kesishmaydi (`npm run test:stands`). Yuk: tribunalar Pastda ~52 ming,
   O'rtada ~110 ming uchburchak (butun kadr ~620 ming).
3. **Sozlamalar** bo'limlarga ajratildi (tepada yorliqlar): O'yin · Boshqaruv · Poyga · Grafika · Kamera · Ovoz ·
   Qo'shimcha. Orqaga (‹) va «Yopish» tugmalari doim tepada; oxirgi ochilgan bo'lim eslab qolinadi.
4. **Telefon HUD**: haydash paytida aylanalar ro'yxati oynasi va sessiya soati endi ko'rsatilmaydi. Mashg'ulot
   (practice) oxirida — vaqt tugaganda yoki chiqishda — **umumiy statistika**: aylanalar soni, eng yaxshi aylana va
   sektorlari, ideal aylana, o'rtacha va barqarorlik, maksimal tezlik, masofa, shinalar, to'liq aylanalar ro'yxati.
   Qolgan sessiya vaqti pauza menyusida.
5. Android: `VektorGP-v54.apk` — versionCode 8, 1.9-v54.
